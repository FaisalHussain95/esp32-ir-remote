#include "schedule.h"
#include <string.h>
#include <time.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"
#include "esp_netif_sntp.h"
#include "esp_log.h"
#include "nvs.h"
#include "ac.h"
#include "codes.h"

static const char *TAG = "sched";

static sched_t s_items[SCHED_MAX];
static int s_n;
static SemaphoreHandle_t s_lock;

bool schedule_time_valid(void)
{
    time_t now = time(NULL);
    struct tm tm;
    localtime_r(&now, &tm);
    return tm.tm_year >= (2024 - 1900);
}

/* Layout written by the first firmware (single AC, 4 fan speeds). */
typedef struct {
    uint8_t enabled;
    uint8_t hour, minute;
    uint8_t days;
    uint8_t action;
    uint8_t mode, temp, fan;  /* fan: 0 auto, 1 low, 2 medium, 3 high */
    int16_t code_id;
} sched_v1_t;

static void load(void)
{
    nvs_handle_t h;
    if (nvs_open("sched", NVS_READONLY, &h) != ESP_OK) {
        return;
    }
    size_t len = sizeof(s_items);
    if (nvs_get_blob(h, "items2", s_items, &len) == ESP_OK && len % sizeof(sched_t) == 0) {
        s_n = len / sizeof(sched_t);
    } else {
        sched_v1_t old[SCHED_MAX];
        len = sizeof(old);
        if (nvs_get_blob(h, "items", old, &len) == ESP_OK && len % sizeof(sched_v1_t) == 0) {
            static const uint8_t fan_map[4] = {0, 2, 3, 4}; /* -> irlib auto, low, medium, high */
            s_n = len / sizeof(sched_v1_t);
            for (int i = 0; i < s_n; i++) {
                sched_t *d = &s_items[i];
                memset(d, 0, sizeof(*d));
                d->enabled = old[i].enabled;
                d->hour = old[i].hour;
                d->minute = old[i].minute;
                d->days = old[i].days;
                d->action = old[i].action;
                d->mode = old[i].mode;
                d->temp = old[i].temp;
                d->fan = old[i].fan < 4 ? fan_map[old[i].fan] : 0;
                d->code_id = old[i].code_id;
                d->ac_idx = 0;
            }
            ESP_LOGI(TAG, "Migrated %d schedules", s_n);
        }
    }
    nvs_close(h);
}

int schedule_get(sched_t *out)
{
    xSemaphoreTake(s_lock, portMAX_DELAY);
    memcpy(out, s_items, sizeof(sched_t) * s_n);
    int n = s_n;
    xSemaphoreGive(s_lock);
    return n;
}

esp_err_t schedule_set(const sched_t *in, int n)
{
    if (n < 0 || n > SCHED_MAX) {
        return ESP_ERR_INVALID_ARG;
    }
    xSemaphoreTake(s_lock, portMAX_DELAY);
    memcpy(s_items, in, sizeof(sched_t) * n);
    s_n = n;
    xSemaphoreGive(s_lock);
    nvs_handle_t h;
    esp_err_t err = nvs_open("sched", NVS_READWRITE, &h);
    if (err == ESP_OK) {
        err = n ? nvs_set_blob(h, "items2", in, sizeof(sched_t) * n) : nvs_erase_key(h, "items2");
        nvs_erase_key(h, "items"); /* old layout */
        if (err == ESP_ERR_NVS_NOT_FOUND) {
            err = ESP_OK;
        }
        nvs_commit(h);
        nvs_close(h);
    }
    return err;
}

static void run(const sched_t *s)
{
    if (s->action == SCHED_AC_OFF || s->action == SCHED_AC_ON) {
        ac_unit_t u;
        if (!ac_get(s->ac_idx, &u)) {
            ESP_LOGW(TAG, "AC unit %d does not exist", s->ac_idx);
            return;
        }
        if (s->action == SCHED_AC_OFF) {
            u.st.power = false;
        } else {
            u.st.power = true;
            u.st.mode = s->mode <= 4 ? (int8_t)s->mode : 1;
            if (s->temp) {
                u.st.temp = s->temp;
            }
            u.st.fan = s->fan <= 6 ? (int8_t)s->fan : 0;
        }
        ac_set_state(s->ac_idx, &u.st);
    } else if (s->action == SCHED_SEND_CODE) {
        codes_send(s->code_id);
    }
}

static void sched_task(void *arg)
{
    int last_key = -1;
    for (;;) {
        vTaskDelay(pdMS_TO_TICKS(5000));
        if (!schedule_time_valid()) {
            continue;
        }
        time_t now = time(NULL);
        struct tm tm;
        localtime_r(&now, &tm);
        int key = tm.tm_yday * 1440 + tm.tm_hour * 60 + tm.tm_min;
        if (key == last_key) {
            continue;
        }
        last_key = key;
        sched_t items[SCHED_MAX];
        int n = schedule_get(items);
        for (int i = 0; i < n; i++) {
            const sched_t *s = &items[i];
            if (s->enabled && s->hour == tm.tm_hour && s->minute == tm.tm_min && (s->days & (1 << tm.tm_wday))) {
                ESP_LOGI(TAG, "Running schedule #%d (action %d)", i, s->action);
                run(s);
            }
        }
    }
}

void schedule_start(void)
{
    s_lock = xSemaphoreCreateMutex();
    load();
    esp_sntp_config_t cfg = ESP_NETIF_SNTP_DEFAULT_CONFIG("pool.ntp.org");
    esp_netif_sntp_init(&cfg);
    xTaskCreate(sched_task, "sched", 4096, NULL, 3, NULL);
}
