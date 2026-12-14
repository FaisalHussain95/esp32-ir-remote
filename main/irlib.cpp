// C API over IRremoteESP8266 (UNIT_TEST mode). See irlib.h.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <ctype.h>
#include <string>

#include "IRremoteESP8266.h"
#include "IRsend.h"
#include "IRac.h"
#include "IRutils.h"
#include "IRtext.h"
#include "IRsend_test.h"

#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/queue.h"
#include "freertos/semphr.h"
#include "esp_heap_caps.h"
#include "esp_log.h"

#include "irlib.h"
#include "ir.h"

static const char *TAG = "irlib";

#define WORKER_STACK 16384
#define MAX_MODELS 64
#define MODEL_ID_MAX 15

namespace {

enum job_kind_t { J_AC, J_AC_PREV, J_VALUE, J_RAW };

struct job_t {
    job_kind_t kind;
    int unit;
    int protocol;
    int16_t model;
    const irlib_ac_state_t *st;
    uint64_t value;
    uint16_t bits;
    uint16_t repeat;
    const uint16_t *raw;
    size_t n;
    uint16_t khz;
    uint8_t count;
    esp_err_t result;
    SemaphoreHandle_t done;
};

struct msg_t {
    job_t *job;              // synchronous job, or
    void (*fn)(void *arg);   // asynchronous function
    void *arg;
};

struct model_entry_t {
    int16_t protocol;
    int16_t model;
    char name[32];
};

}  // namespace

static QueueHandle_t s_q;
static TaskHandle_t s_worker;
static uint32_t *s_cap;                       // IRLIB_CAPTURE_MAX entries, worker only
static IRac *s_ac[IRLIB_AC_UNITS];            // worker only
static irlib_proto_t *s_protos;
static int s_nprotos;
static model_entry_t *s_models;
static int s_nmodels;
static bool s_tables_ready;

/* ------------------------------------------------------------------ helpers */

template <typename T>
static T clamp_enum(int v, int lo, int hi, T def)
{
    return (v >= lo && v <= hi) ? static_cast<T>(v) : def;
}

static stdAc::state_t to_std(int protocol, int16_t model, const irlib_ac_state_t *st)
{
    stdAc::state_t s;
    s.protocol = static_cast<decode_type_t>(protocol);
    s.model = model;
    s.power = st->power;
    s.mode = clamp_enum<stdAc::opmode_t>(st->mode, 0, 4, stdAc::opmode_t::kAuto);
    s.degrees = st->temp;
    s.celsius = st->celsius;
    s.fanspeed = clamp_enum<stdAc::fanspeed_t>(st->fan, 0, 6, stdAc::fanspeed_t::kAuto);
    s.swingv = clamp_enum<stdAc::swingv_t>(st->swingv, -1, 6, stdAc::swingv_t::kOff);
    s.swingh = clamp_enum<stdAc::swingh_t>(st->swingh, -1, 6, stdAc::swingh_t::kOff);
    s.quiet = st->quiet;
    s.turbo = st->turbo;
    s.econo = st->econo;
    s.light = st->light;
    s.filter = st->filter;
    s.clean = st->clean;
    s.beep = st->beep;
    s.sleep = st->sleep < 0 ? -1 : st->sleep;
    s.clock = -1;
    return s;
}

/* Play whatever the library just recorded into the capture buffer. */
static esp_err_t play_capture(bool lib_ok)
{
    const ir_capture_t &c = g_ir_capture;
    uint16_t n = c.n;
    uint32_t freq = c.freq;
    bool overflow = c.overflow;
    ir_capture_reset(nullptr, 0);
    if (!lib_ok || n == 0) {
        return ESP_ERR_NOT_SUPPORTED;
    }
    if (overflow) {
        ESP_LOGE(TAG, "IR message longer than %d durations", IRLIB_CAPTURE_MAX);
        return ESP_ERR_INVALID_SIZE;
    }
    return ir_send(s_cap, n, 1, freq);
}

static esp_err_t do_ac(job_t *j)
{
    const decode_type_t type = static_cast<decode_type_t>(j->protocol);
    if (!IRac::isProtocolSupported(type) || type == decode_type_t::YORK) {
        return ESP_ERR_NOT_SUPPORTED;
    }
    stdAc::state_t s = to_std(j->protocol, j->model, j->st);
    if (j->kind == J_AC_PREV) {
        IRac *ac = s_ac[j->unit];
        ac->next = s;
        ac->markAsSent();
        return ESP_OK;
    }
    ir_capture_reset(s_cap, IRLIB_CAPTURE_MAX);
    bool ok;
    if (j->unit >= 0) {
        IRac *ac = s_ac[j->unit];
        ac->next = s;
        ok = ac->sendAc();     // uses and then updates the unit's previous state
    } else {
        IRac ac(0);
        ok = ac.sendAc(s, nullptr);
    }
    return play_capture(ok);
}

static esp_err_t do_value(job_t *j)
{
    decode_type_t type = static_cast<decode_type_t>(j->protocol);
    if (hasACState(type)) {
        return ESP_ERR_NOT_SUPPORTED;  // byte-array protocol: not sendable as a value
    }
    uint16_t bits = j->bits ? j->bits : IRsend::defaultBits(type);
    if (bits == 0 || bits > 64) {
        return ESP_ERR_INVALID_ARG;
    }
    IRsendTest tx(0);
    tx.enableIROut(38000);  // defined carrier even if a protocol forgets to set one
    ir_capture_reset(s_cap, IRLIB_CAPTURE_MAX);
    bool ok = tx.send(type, j->value, bits, j->repeat);
    return play_capture(ok);
}

static esp_err_t do_raw(job_t *j)
{
    if (!j->raw || j->n == 0 || j->n > IRLIB_CAPTURE_MAX) {
        return ESP_ERR_INVALID_ARG;
    }
    for (size_t i = 0; i < j->n; i++) {
        s_cap[i] = j->raw[i];
    }
    uint32_t hz = (j->khz ? j->khz : 38) * 1000u;
    return ir_send(s_cap, j->n, j->count ? j->count : 1, hz);
}

static esp_err_t execute(job_t *j)
{
    switch (j->kind) {
    case J_AC:
    case J_AC_PREV:
        return do_ac(j);
    case J_VALUE:
        return do_value(j);
    case J_RAW:
        return do_raw(j);
    }
    return ESP_ERR_INVALID_ARG;
}

static void worker(void *arg)
{
    (void)arg;
    msg_t m;
    for (;;) {
        if (xQueueReceive(s_q, &m, portMAX_DELAY) != pdTRUE) {
            continue;
        }
        if (m.job) {
            m.job->result = execute(m.job);
            xSemaphoreGive(m.job->done);
        } else if (m.fn) {
            m.fn(m.arg);
        }
    }
}

/* Run a job on the worker and wait for it (inline when already on the worker). */
static esp_err_t submit(job_t *j)
{
    if (!s_q) {
        return ESP_ERR_INVALID_STATE;
    }
    if (xTaskGetCurrentTaskHandle() == s_worker) {
        return execute(j);
    }
    StaticSemaphore_t sbuf;
    j->done = xSemaphoreCreateBinaryStatic(&sbuf);
    j->result = ESP_FAIL;
    msg_t m = {j, nullptr, nullptr};
    if (xQueueSend(s_q, &m, portMAX_DELAY) != pdTRUE) {
        vSemaphoreDelete(j->done);
        return ESP_FAIL;
    }
    xSemaphoreTake(j->done, portMAX_DELAY);
    vSemaphoreDelete(j->done);
    return j->result;
}

static job_t new_job(job_kind_t kind)
{
    job_t j;
    memset(&j, 0, sizeof(j));
    j.kind = kind;
    j.unit = -1;
    j.model = -1;
    return j;
}

static int cmp_proto(const void *a, const void *b)
{
    return strcmp(static_cast<const irlib_proto_t *>(a)->name, static_cast<const irlib_proto_t *>(b)->name);
}

static bool is_number(const char *s)
{
    if (!s || !*s) {
        return false;
    }
    if (*s == '-') {
        s++;
    }
    if (!*s) {
        return false;
    }
    for (; *s; s++) {
        if (!isdigit(static_cast<unsigned char>(*s))) {
            return false;
        }
    }
    return true;
}

/* Protocol list (sorted by name) and named A/C models. Built once, on first use
 * (codes_init may need it before irlib_init); boot is single threaded. */
static bool build_tables(void)
{
    if (s_tables_ready) {
        return true;
    }
    const int max_protos = static_cast<int>(kLastDecodeType) + 1;
    s_protos = static_cast<irlib_proto_t *>(heap_caps_calloc(max_protos, sizeof(irlib_proto_t), MALLOC_CAP_SPIRAM));
    if (!s_protos) {
        s_protos = static_cast<irlib_proto_t *>(calloc(max_protos, sizeof(irlib_proto_t)));
    }
    s_models = static_cast<model_entry_t *>(calloc(MAX_MODELS, sizeof(model_entry_t)));
    if (!s_protos || !s_models) {
        return false;
    }
    const std::string unknown(kUnknownStr);
    for (int i = 1; i <= static_cast<int>(kLastDecodeType); i++) {
        const decode_type_t t = static_cast<decode_type_t>(i);
        std::string name = typeToString(t);
        if (name.empty() || name == unknown) {
            continue;
        }
        irlib_proto_t *p = &s_protos[s_nprotos++];
        p->id = static_cast<int16_t>(i);
        snprintf(p->name, sizeof(p->name), "%s", name.c_str());
        // v2.9.0 lists YORK as supported by IRac but IRac::sendAc() has no case for it.
        p->ac = IRac::isProtocolSupported(t) && t != decode_type_t::YORK;
        p->state = hasACState(t);
        p->bits = IRsend::defaultBits(t);
        if (!p->ac) {
            continue;
        }
        for (int m = 0; m <= MODEL_ID_MAX && s_nmodels < MAX_MODELS; m++) {
            std::string mn = irutils::modelToStr(t, static_cast<int16_t>(m));
            if (mn.empty() || mn == unknown) {
                continue;
            }
            model_entry_t *e = &s_models[s_nmodels++];
            e->protocol = static_cast<int16_t>(i);
            e->model = static_cast<int16_t>(m);
            snprintf(e->name, sizeof(e->name), "%s", mn.c_str());
        }
    }
    qsort(s_protos, s_nprotos, sizeof(irlib_proto_t), cmp_proto);
    s_tables_ready = true;
    return true;
}

/* ------------------------------------------------------------------ C API */

extern "C" esp_err_t irlib_init(void)
{
    if (s_q) {
        return ESP_OK;
    }
    s_cap = static_cast<uint32_t *>(heap_caps_calloc(IRLIB_CAPTURE_MAX, sizeof(uint32_t), MALLOC_CAP_SPIRAM));
    if (!s_cap) {
        s_cap = static_cast<uint32_t *>(calloc(IRLIB_CAPTURE_MAX, sizeof(uint32_t)));
    }
    if (!s_cap) {
        return ESP_ERR_NO_MEM;
    }

    if (!build_tables()) {
        return ESP_ERR_NO_MEM;
    }

    for (int u = 0; u < IRLIB_AC_UNITS; u++) {
        s_ac[u] = new IRac(0);
    }

    s_q = xQueueCreate(8, sizeof(msg_t));
    if (!s_q) {
        return ESP_ERR_NO_MEM;
    }
    /* Task stacks come from internal RAM by default. */
    if (xTaskCreatePinnedToCore(worker, "irlib", WORKER_STACK, nullptr, 6, &s_worker, 1) != pdPASS) {
        vQueueDelete(s_q);
        s_q = nullptr;
        return ESP_ERR_NO_MEM;
    }
    int nac = 0;
    for (int i = 0; i < s_nprotos; i++) {
        nac += s_protos[i].ac ? 1 : 0;
    }
    ESP_LOGI(TAG, "IRremoteESP8266: %d protocols (%d A/C), %d named A/C models", s_nprotos, nac, s_nmodels);
    return ESP_OK;
}

extern "C" int irlib_protocols(const irlib_proto_t **list)
{
    build_tables();
    if (list) {
        *list = s_protos;
    }
    return s_nprotos;
}

extern "C" int irlib_protocol_from_name(const char *name)
{
    build_tables();
    if (!name || !*name) {
        return -1;
    }
    if (is_number(name)) {
        int id = atoi(name);
        for (int i = 0; i < s_nprotos; i++) {
            if (s_protos[i].id == id) {
                return id;
            }
        }
        return -1;
    }
    for (int i = 0; i < s_nprotos; i++) {
        if (strcasecmp(s_protos[i].name, name) == 0) {
            return s_protos[i].id;
        }
    }
    return -1;
}

extern "C" const char *irlib_protocol_name(int protocol)
{
    build_tables();
    for (int i = 0; i < s_nprotos; i++) {
        if (s_protos[i].id == protocol) {
            return s_protos[i].name;
        }
    }
    return "UNKNOWN";
}

extern "C" int irlib_ac_models(int protocol, int16_t *ids, const char **names, int max)
{
    build_tables();
    int n = 0;
    for (int i = 0; i < s_nmodels && n < max; i++) {
        if (s_models[i].protocol == protocol) {
            if (ids) {
                ids[n] = s_models[i].model;
            }
            if (names) {
                names[n] = s_models[i].name;
            }
            n++;
        }
    }
    return n;
}

extern "C" const char *irlib_model_name(int protocol, int16_t model)
{
    build_tables();
    for (int i = 0; i < s_nmodels; i++) {
        if (s_models[i].protocol == protocol && s_models[i].model == model) {
            return s_models[i].name;
        }
    }
    return nullptr;
}

extern "C" int16_t irlib_model_from_name(const char *name)
{
    build_tables();
    if (!name || !*name) {
        return -1;
    }
    if (is_number(name)) {
        int v = atoi(name);
        return (v >= -1 && v <= 32767) ? static_cast<int16_t>(v) : -1;
    }
    for (int i = 0; i < s_nmodels; i++) {
        if (strcasecmp(s_models[i].name, name) == 0) {
            return s_models[i].model;
        }
    }
    return IRac::strToModel(name, -1);
}

extern "C" void irlib_ac_default_state(irlib_ac_state_t *st)
{
    memset(st, 0, sizeof(*st));
    st->power = true;
    st->mode = 1;          // cool
    st->temp = 24;
    st->celsius = true;
    st->fan = 0;           // auto
    st->swingv = -1;       // off
    st->swingh = -1;       // off
    st->light = true;      // keep the unit's display on
    st->sleep = -1;
}

extern "C" esp_err_t irlib_send_ac(int unit, int protocol, int16_t model, const irlib_ac_state_t *st)
{
    if (!st || unit < -1 || unit >= IRLIB_AC_UNITS) {
        return ESP_ERR_INVALID_ARG;
    }
    job_t j = new_job(J_AC);
    j.unit = unit;
    j.protocol = protocol;
    j.model = model;
    j.st = st;
    return submit(&j);
}

extern "C" esp_err_t irlib_ac_set_prev(int unit, int protocol, int16_t model, const irlib_ac_state_t *st)
{
    if (!st || unit < 0 || unit >= IRLIB_AC_UNITS) {
        return ESP_ERR_INVALID_ARG;
    }
    job_t j = new_job(J_AC_PREV);
    j.unit = unit;
    j.protocol = protocol;
    j.model = model;
    j.st = st;
    return submit(&j);
}

extern "C" esp_err_t irlib_send_value(int protocol, uint64_t value, uint16_t bits, uint16_t repeat)
{
    if (protocol <= 0 || protocol > static_cast<int>(kLastDecodeType)) {
        return ESP_ERR_NOT_SUPPORTED;
    }
    job_t j = new_job(J_VALUE);
    j.protocol = protocol;
    j.value = value;
    j.bits = bits;
    j.repeat = repeat > 20 ? 20 : repeat;
    return submit(&j);
}

extern "C" esp_err_t irlib_send_raw(const uint16_t *d, size_t n, uint16_t khz, uint8_t count)
{
    if (!d || n == 0 || n > IRLIB_CAPTURE_MAX) {
        return ESP_ERR_INVALID_ARG;
    }
    job_t j = new_job(J_RAW);
    j.raw = d;
    j.n = n;
    j.khz = khz;
    j.count = count;
    return submit(&j);
}

extern "C" esp_err_t irlib_run_async(void (*fn)(void *arg), void *arg)
{
    if (!s_q || !fn) {
        return ESP_ERR_INVALID_STATE;
    }
    msg_t m = {nullptr, fn, arg};
    return xQueueSend(s_q, &m, pdMS_TO_TICKS(100)) == pdTRUE ? ESP_OK : ESP_ERR_TIMEOUT;
}

static inline uint32_t rev8(uint32_t b)
{
    return static_cast<uint32_t>(reverseBits(b & 0xFF, 8));
}

extern "C" esp_err_t irlib_from_flipper(const char *proto, uint32_t address, uint32_t command,
                                        int *protocol, uint64_t *value, uint16_t *bits, uint16_t *repeat)
{
    if (!proto || !protocol || !value || !bits || !repeat) {
        return ESP_ERR_INVALID_ARG;
    }
    IRsend enc(0);  // encode helpers only, nothing is transmitted
    *repeat = 0;
    if (strcasecmp(proto, "NEC") == 0) {
        // 8-bit address & command, inverses added by encodeNEC (address <= 0xFF).
        *protocol = NEC;
        *value = enc.encodeNEC(static_cast<uint16_t>(address & 0xFF), static_cast<uint16_t>(command & 0xFF));
        *bits = kNECBits;
    } else if (strcasecmp(proto, "NECext") == 0) {
        // 16-bit address and 16-bit command, each byte sent LSB first; sendNEC sends MSB first.
        uint32_t a_lo = address & 0xFF, a_hi = (address >> 8) & 0xFF;
        uint32_t c_lo = command & 0xFF, c_hi = (command >> 8) & 0xFF;
        *protocol = NEC;
        *value = (rev8(a_lo) << 24) | (rev8(a_hi) << 16) | (rev8(c_lo) << 8) | rev8(c_hi);
        *bits = kNECBits;
    } else if (strcasecmp(proto, "Samsung32") == 0) {
        *protocol = SAMSUNG;
        *value = enc.encodeSAMSUNG(static_cast<uint8_t>(address & 0xFF), static_cast<uint8_t>(command & 0xFF));
        *bits = kSamsungBits;
    } else if (strcasecmp(proto, "SIRC") == 0) {
        *protocol = SONY;
        *value = enc.encodeSony(kSony12Bits, static_cast<uint16_t>(command & 0x7F),
                                static_cast<uint16_t>(address & 0x1F));
        *bits = kSony12Bits;
        *repeat = 2;
    } else if (strcasecmp(proto, "SIRC15") == 0) {
        *protocol = SONY;
        *value = enc.encodeSony(kSony15Bits, static_cast<uint16_t>(command & 0x7F),
                                static_cast<uint16_t>(address & 0xFF));
        *bits = kSony15Bits;
        *repeat = 2;
    } else if (strcasecmp(proto, "SIRC20") == 0) {
        // Flipper: 13-bit address = 5-bit device | 8-bit extended << 5.
        *protocol = SONY;
        *value = enc.encodeSony(kSony20Bits, static_cast<uint16_t>(command & 0x7F),
                                static_cast<uint16_t>(address & 0x1F),
                                static_cast<uint16_t>((address >> 5) & 0xFF));
        *bits = kSony20Bits;
        *repeat = 2;
    } else if (strcasecmp(proto, "RC5") == 0) {
        *protocol = RC5;
        *value = enc.encodeRC5(static_cast<uint8_t>(address & 0x1F), static_cast<uint8_t>(command & 0x3F));
        *bits = kRC5Bits;
    } else if (strcasecmp(proto, "RC5X") == 0) {
        // RC5X = field bit 0 = 7th command bit set.
        *protocol = RC5X;
        *value = enc.encodeRC5X(static_cast<uint8_t>(address & 0x1F),
                                static_cast<uint8_t>((command & 0x7F) | 0x40));
        *bits = kRC5XBits;
    } else if (strcasecmp(proto, "RC6") == 0) {
        *protocol = RC6;
        *value = enc.encodeRC6(address & 0xFF, static_cast<uint8_t>(command & 0xFF), kRC6Mode0Bits);
        *bits = kRC6Mode0Bits;
    } else {
        return ESP_ERR_NOT_SUPPORTED;
    }
    return ESP_OK;
}
