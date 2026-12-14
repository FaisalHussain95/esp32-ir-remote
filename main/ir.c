#include "ir.h"
#include <string.h>
#include <stdlib.h>
#include <inttypes.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/queue.h"
#include "freertos/semphr.h"
#include "driver/rmt_tx.h"
#include "driver/rmt_rx.h"
#include "driver/gpio.h"
#include "esp_heap_caps.h"
#include "esp_timer.h"
#include "esp_log.h"

static const char *TAG = "ir";

#define RES_HZ 1000000          /* 1 tick = 1 us */
#define RX_DMA_SYMBOLS 1024     /* receive buffer with DMA (long AC frames) */
#define RX_NODMA_SYMBOLS 192    /* all 4 RX memory blocks of the S3 without DMA */
#define MAX_SYM_DURATION 32767u /* 15-bit duration field */
#define MIN_TRAILING_GAP 20000u /* us of silence after every transmission */

static rmt_channel_handle_t s_tx, s_rx;
static rmt_encoder_handle_t s_copy;
static QueueHandle_t s_rx_q;
static SemaphoreHandle_t s_tx_lock;
static rmt_symbol_word_t *s_rx_buf;
static size_t s_rx_buf_syms;
static uint32_t *s_rx_dur;      /* IR_RX_MAX entries */
static volatile int64_t s_ignore_rx_until;
static ir_rx_cb_t s_cb;
static uint32_t s_default_carrier;
static uint32_t s_cur_carrier;  /* carrier currently applied to the TX channel (0 = none) */

static const rmt_receive_config_t s_rx_cfg = {
    .signal_range_min_ns = 1250,       /* glitch filter */
    .signal_range_max_ns = 12000000,   /* a 12 ms silence ends a frame */
};

static bool IRAM_ATTR rx_done(rmt_channel_handle_t ch, const rmt_rx_done_event_data_t *ed, void *ctx)
{
    (void)ch;
    (void)ctx;
    BaseType_t woken = pdFALSE;
    xQueueSendFromISR(s_rx_q, ed, &woken);
    return woken == pdTRUE;
}

static void rx_task(void *arg)
{
    (void)arg;
    rmt_rx_done_event_data_t ev;
    ESP_ERROR_CHECK(rmt_receive(s_rx, s_rx_buf, s_rx_buf_syms * sizeof(rmt_symbol_word_t), &s_rx_cfg));
    for (;;) {
        if (xQueueReceive(s_rx_q, &ev, portMAX_DELAY) != pdTRUE) {
            continue;
        }
        /* Convert symbols to alternating mark/space durations (mark = level 1, input inverted). */
        size_t n = 0;
        int last_level = -1;
        for (size_t i = 0; i < ev.num_symbols && n < IR_RX_MAX; i++) {
            const rmt_symbol_word_t s = ev.received_symbols[i];
            const uint32_t d[2] = {s.duration0, s.duration1};
            const int l[2] = {s.level0, s.level1};
            for (int k = 0; k < 2 && n < IR_RX_MAX; k++) {
                if (d[k] == 0) {
                    continue;
                }
                if (n == 0 && l[k] == 0) {
                    continue; /* frames must start with a mark */
                }
                if (l[k] == last_level && n > 0) {
                    s_rx_dur[n - 1] += d[k];
                } else {
                    s_rx_dur[n++] = d[k];
                    last_level = l[k];
                }
            }
        }
        /* Re-arm immediately so we don't miss the next frame. */
        esp_err_t err = rmt_receive(s_rx, s_rx_buf, s_rx_buf_syms * sizeof(rmt_symbol_word_t), &s_rx_cfg);
        if (err != ESP_OK) {
            ESP_LOGE(TAG, "rmt_receive failed: %s", esp_err_to_name(err));
            vTaskDelay(pdMS_TO_TICKS(100));
            rmt_receive(s_rx, s_rx_buf, s_rx_buf_syms * sizeof(rmt_symbol_word_t), &s_rx_cfg);
        }

        if (esp_timer_get_time() < s_ignore_rx_until) {
            continue; /* our own transmission reflected back */
        }
        if (n >= 4 && s_cb) {
            s_cb(s_rx_dur, n);
        }
    }
}

/* Must be called with the TX channel disabled. */
static esp_err_t apply_carrier(uint32_t hz)
{
    esp_err_t err;
    if (hz == 0) {
        err = rmt_apply_carrier(s_tx, NULL); /* NULL removes the carrier */
    } else {
        rmt_carrier_config_t carrier = {
            .frequency_hz = hz,
            .duty_cycle = 0.5f,
            .flags.polarity_active_low = false,
        };
        err = rmt_apply_carrier(s_tx, &carrier);
    }
    if (err == ESP_OK) {
        s_cur_carrier = hz;
    }
    return err;
}

esp_err_t ir_init(int tx_gpio, int rx_gpio, uint32_t carrier_hz)
{
    s_tx_lock = xSemaphoreCreateMutex();
    if (!s_tx_lock) {
        return ESP_ERR_NO_MEM;
    }
    s_default_carrier = carrier_hz ? carrier_hz : 38000;

    /* --- Transmitter: GPIO high = LED on (NPN driver, not inverted) --- */
    rmt_tx_channel_config_t tx_cfg = {
        .gpio_num = tx_gpio,
        .clk_src = RMT_CLK_SRC_DEFAULT,
        .resolution_hz = RES_HZ,
        .mem_block_symbols = 96,
        .trans_queue_depth = 4,
    };
    ESP_ERROR_CHECK(rmt_new_tx_channel(&tx_cfg, &s_tx));
    ESP_ERROR_CHECK(apply_carrier(s_default_carrier));
    rmt_copy_encoder_config_t cc = {};
    ESP_ERROR_CHECK(rmt_new_copy_encoder(&cc, &s_copy));
    ESP_ERROR_CHECK(rmt_enable(s_tx));

    if (rx_gpio < 0) {
        ESP_LOGW(TAG, "No IR receiver configured: learn mode disabled");
        ESP_LOGI(TAG, "IR ready: TX GPIO%d, carrier %" PRIu32 " Hz", tx_gpio, s_default_carrier);
        return ESP_OK;
    }

    /* --- Receiver: demodulating receiver, output active low --- */
    s_rx_q = xQueueCreate(4, sizeof(rmt_rx_done_event_data_t));
    s_rx_dur = heap_caps_calloc(IR_RX_MAX, sizeof(uint32_t), MALLOC_CAP_SPIRAM);
    if (!s_rx_dur) {
        s_rx_dur = calloc(IR_RX_MAX, sizeof(uint32_t));
    }
    if (!s_rx_q || !s_rx_dur) {
        return ESP_ERR_NO_MEM;
    }
    rmt_rx_channel_config_t rx_cfg = {
        .gpio_num = rx_gpio,
        .clk_src = RMT_CLK_SRC_DEFAULT,
        .resolution_hz = RES_HZ,
        .mem_block_symbols = 64,
        .flags.invert_in = true,
        .flags.with_dma = true,
    };
    s_rx_buf_syms = RX_DMA_SYMBOLS;
    if (rmt_new_rx_channel(&rx_cfg, &s_rx) != ESP_OK) {
        ESP_LOGW(TAG, "RMT RX DMA unavailable, falling back to %d symbols", RX_NODMA_SYMBOLS);
        rx_cfg.flags.with_dma = false;
        rx_cfg.mem_block_symbols = RX_NODMA_SYMBOLS;
        s_rx_buf_syms = RX_NODMA_SYMBOLS;
        ESP_ERROR_CHECK(rmt_new_rx_channel(&rx_cfg, &s_rx));
    }
    gpio_pullup_en(rx_gpio);
    s_rx_buf = heap_caps_aligned_calloc(64, s_rx_buf_syms, sizeof(rmt_symbol_word_t),
                                        MALLOC_CAP_DMA | MALLOC_CAP_INTERNAL);
    if (!s_rx_buf) {
        return ESP_ERR_NO_MEM;
    }
    rmt_rx_event_callbacks_t cbs = {.on_recv_done = rx_done};
    ESP_ERROR_CHECK(rmt_rx_register_event_callbacks(s_rx, &cbs, NULL));
    ESP_ERROR_CHECK(rmt_enable(s_rx));

    xTaskCreatePinnedToCore(rx_task, "ir_rx", 4096, NULL, 10, NULL, 1);
    ESP_LOGI(TAG, "IR ready: TX GPIO%d, RX GPIO%d, carrier %" PRIu32 " Hz", tx_gpio, rx_gpio,
             s_default_carrier);
    return ESP_OK;
}

uint32_t ir_default_carrier(void)
{
    return s_default_carrier;
}

bool ir_has_receiver(void)
{
    return s_rx != NULL;
}

void ir_set_rx_callback(ir_rx_cb_t cb)
{
    s_cb = cb;
}

/* Number of RMT half-symbols needed for one duration (long ones split into 32767-tick chunks). */
static inline size_t halves_for(uint32_t d)
{
    return d == 0 ? 1 : (size_t)((d + MAX_SYM_DURATION - 1) / MAX_SYM_DURATION);
}

/* Append one level/duration to the symbol stream, splitting long durations. */
static void push(rmt_symbol_word_t *sym, size_t *ns, size_t *half, int level, uint32_t d)
{
    if (d == 0) {
        d = 1;
    }
    while (d > 0) {
        uint32_t chunk = d > MAX_SYM_DURATION ? MAX_SYM_DURATION : d;
        d -= chunk;
        if (*half == 0) {
            sym[*ns].level0 = level;
            sym[*ns].duration0 = chunk;
            *half = 1;
        } else {
            sym[*ns].level1 = level;
            sym[*ns].duration1 = chunk;
            (*ns)++;
            *half = 0;
        }
    }
}

esp_err_t ir_send(const uint32_t *durations, size_t n, uint8_t count, uint32_t carrier_hz)
{
    if (!durations || n == 0 || n > IR_MAX_SEND) {
        return ESP_ERR_INVALID_ARG;
    }
    if (!s_tx) {
        return ESP_ERR_INVALID_STATE;
    }
    if (count == 0) {
        count = 1;
    }
    if (carrier_hz != 0 && (carrier_hz < 10000 || carrier_hz > 500000)) {
        carrier_hz = s_default_carrier; /* nonsense value: use the default */
    }

    /* Exact sizing: every duration needs ceil(d / 32767) halves, plus the trailing gap. */
    const bool odd = (n & 1) != 0;
    size_t halves = 0;
    for (size_t i = 0; i < n; i++) {
        uint32_t d = durations[i];
        if (!odd && i == n - 1 && d < MIN_TRAILING_GAP) {
            d = MIN_TRAILING_GAP;
        }
        halves += halves_for(d);
    }
    if (odd) {
        halves += halves_for(MIN_TRAILING_GAP);
    }
    const size_t cap = (halves + 1) / 2;

    rmt_symbol_word_t *sym = heap_caps_calloc(cap, sizeof(*sym), MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
    if (!sym) {
        sym = heap_caps_calloc(cap, sizeof(*sym), MALLOC_CAP_SPIRAM);
    }
    if (!sym) {
        return ESP_ERR_NO_MEM;
    }
    size_t ns = 0, half = 0;
    uint64_t total_us = 0;
    for (size_t i = 0; i < n; i++) {
        uint32_t d = durations[i] ? durations[i] : 1;
        if (!odd && i == n - 1 && d < MIN_TRAILING_GAP) {
            d = MIN_TRAILING_GAP;
        }
        push(sym, &ns, &half, (i & 1) ? 0 : 1, d);
        total_us += d;
    }
    if (odd) {
        push(sym, &ns, &half, 0, MIN_TRAILING_GAP);
        total_us += MIN_TRAILING_GAP;
    }
    if (half) {
        /* Complete the last symbol with 1 us of silence (still within `cap`). */
        sym[ns].level1 = 0;
        sym[ns].duration1 = 1;
        ns++;
        half = 0;
    }

    int timeout_ms = (int)(total_us / 1000) + 1000;
    xSemaphoreTake(s_tx_lock, portMAX_DELAY);
    esp_err_t err = ESP_OK;
    if (carrier_hz != s_cur_carrier) {
        err = rmt_disable(s_tx);
        if (err == ESP_OK) {
            err = apply_carrier(carrier_hz);
            esp_err_t e2 = rmt_enable(s_tx);
            if (err == ESP_OK) {
                err = e2;
            }
        }
        if (err != ESP_OK) {
            ESP_LOGE(TAG, "carrier change to %" PRIu32 " Hz failed: %s", carrier_hz, esp_err_to_name(err));
        }
    }
    for (int r = 0; r < count && err == ESP_OK; r++) {
        s_ignore_rx_until = esp_timer_get_time() + (int64_t)total_us + 150000;
        rmt_transmit_config_t tc = {.loop_count = 0, .flags.eot_level = 0};
        err = rmt_transmit(s_tx, s_copy, sym, ns * sizeof(*sym), &tc);
        if (err == ESP_OK) {
            err = rmt_tx_wait_all_done(s_tx, timeout_ms);
        }
    }
    s_ignore_rx_until = esp_timer_get_time() + 150000;
    xSemaphoreGive(s_tx_lock);
    free(sym);
    return err;
}
