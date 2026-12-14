#include "ac.h"
#include <stdio.h>
#include <string.h>
#include <stdint.h>
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "esp_timer.h"
#include "esp_log.h"
#include "nvs.h"

static const char *TAG = "ac";

_Static_assert(AC_MAX == IRLIB_AC_UNITS, "AC_MAX must match IRLIB_AC_UNITS");

#define NVS_NS "ac"
#define NVS_KEY "units"
#define DEFAULT_NAME "Living room AC"
#define DEFAULT_PROTOCOL "TCL112AC"   /* Dawlance Mega T3 inverter */

static ac_unit_t s_units[AC_MAX];
static int s_n;
static SemaphoreHandle_t s_lock;
static esp_timer_handle_t s_timer[AC_MAX];
static int64_t s_off_at_us[AC_MAX];

/* ------------------------------------------------------------------ names */

static const char *MODES[] = {"auto", "cool", "heat", "dry", "fan_only"};
static const char *FANS[] = {"auto", "min", "low", "medium", "high", "max", "medium_high"};
static const char *SWINGV[] = {"off", "auto", "highest", "high", "middle", "low", "lowest", "upper_middle"};
static const char *SWINGH[] = {"off", "auto", "left_max", "left", "middle", "right", "right_max", "wide"};
#define COUNT(a) ((int)(sizeof(a) / sizeof((a)[0])))

static int find(const char *const *tab, int n, const char *s)
{
    if (!s) {
        return -1;
    }
    for (int i = 0; i < n; i++) {
        if (strcmp(s, tab[i]) == 0) {
            return i;
        }
    }
    return -1;
}

const char *ac_mode_name(int m) { return (m >= 0 && m < COUNT(MODES)) ? MODES[m] : "auto"; }
const char *ac_fan_name(int f) { return (f >= 0 && f < COUNT(FANS)) ? FANS[f] : "auto"; }
const char *ac_swingv_name(int v) { return (v >= -1 && v < COUNT(SWINGV) - 1) ? SWINGV[v + 1] : "off"; }
const char *ac_swingh_name(int v) { return (v >= -1 && v < COUNT(SWINGH) - 1) ? SWINGH[v + 1] : "off"; }
int ac_mode_from_name(const char *s) { return find(MODES, COUNT(MODES), s); }
int ac_fan_from_name(const char *s) { return find(FANS, COUNT(FANS), s); }

int ac_swingv_from_name(const char *s)
{
    int i = find(SWINGV, COUNT(SWINGV), s);
    return i < 0 ? -2 : i - 1;
}

int ac_swingh_from_name(const char *s)
{
    int i = find(SWINGH, COUNT(SWINGH), s);
    return i < 0 ? -2 : i - 1;
}

/* ------------------------------------------------------------------ helpers */

static void sanitize(irlib_ac_state_t *st)
{
    if (st->mode < 0 || st->mode > 4) st->mode = 1;
    if (st->fan < 0 || st->fan > 6) st->fan = 0;
    if (st->swingv < -1 || st->swingv > 6) st->swingv = -1;
    if (st->swingh < -1 || st->swingh > 6) st->swingh = -1;
    if (!(st->temp == st->temp)) st->temp = st->celsius ? 24 : 75; /* NaN */
    float lo = st->celsius ? 10.0f : 50.0f, hi = st->celsius ? 32.0f : 90.0f;
    if (st->temp < lo) st->temp = lo;
    if (st->temp > hi) st->temp = hi;
    if (st->sleep < -1) st->sleep = -1;
}

/* Caller holds s_lock. */
static void save_locked(void)
{
    nvs_handle_t h;
    if (nvs_open(NVS_NS, NVS_READWRITE, &h) != ESP_OK) {
        return;
    }
    esp_err_t err = nvs_set_blob(h, NVS_KEY, s_units, sizeof(ac_unit_t) * s_n);
    if (err == ESP_OK) {
        err = nvs_commit(h);
    }
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "save failed: %s", esp_err_to_name(err));
    }
    nvs_close(h);
}

static int default_protocol(void)
{
    int p = irlib_protocol_from_name(DEFAULT_PROTOCOL);
    return p > 0 ? p : 0;
}

static bool protocol_is_ac(int protocol)
{
    const irlib_proto_t *list;
    int n = irlib_protocols(&list);
    for (int i = 0; i < n; i++) {
        if (list[i].id == protocol) {
            return list[i].ac;
        }
    }
    return false;
}

/* Runs on the irlib worker task (posted from the esp_timer callback). */
static void off_fire(void *arg)
{
    int idx = (int)(intptr_t)arg;
    ac_unit_t u;
    if (!ac_get(idx, &u)) {
        return;
    }
    ESP_LOGI(TAG, "Sleep timer: turning \"%s\" off", u.name);
    u.st.power = false;
    ac_set_state(idx, &u.st);
}

static void timer_cb(void *arg)
{
    int idx = (int)(intptr_t)arg;
    if (idx >= 0 && idx < AC_MAX) {
        s_off_at_us[idx] = 0;
    }
    /* Never run IRac on the esp_timer task: hand over to the IR worker. */
    if (irlib_run_async(off_fire, arg) != ESP_OK) {
        ESP_LOGE(TAG, "could not queue sleep timer action");
    }
}

/* ------------------------------------------------------------------ API */

void ac_init(void)
{
    s_lock = xSemaphoreCreateMutex();
    for (int i = 0; i < AC_MAX; i++) {
        const esp_timer_create_args_t ta = {.callback = timer_cb, .arg = (void *)(intptr_t)i, .name = "ac_off"};
        esp_timer_create(&ta, &s_timer[i]);
    }

    nvs_handle_t h;
    if (nvs_open(NVS_NS, NVS_READONLY, &h) == ESP_OK) {
        size_t len = sizeof(s_units);
        if (nvs_get_blob(h, NVS_KEY, s_units, &len) == ESP_OK && len % sizeof(ac_unit_t) == 0) {
            s_n = (int)(len / sizeof(ac_unit_t));
        } else {
            s_n = 0;
        }
        nvs_close(h);
    }
    for (int i = 0; i < s_n; i++) {
        s_units[i].name[sizeof(s_units[i].name) - 1] = 0;
        sanitize(&s_units[i].st);
    }
    if (s_n == 0) {
        ac_unit_t *u = &s_units[0];
        memset(u, 0, sizeof(*u));
        strlcpy(u->name, DEFAULT_NAME, sizeof(u->name));
        u->protocol = (int16_t)default_protocol();
        u->model = -1;
        irlib_ac_default_state(&u->st);
        u->st.power = false;
        s_n = 1;
        xSemaphoreTake(s_lock, portMAX_DELAY);
        save_locked();
        xSemaphoreGive(s_lock);
        ESP_LOGI(TAG, "Created default unit \"%s\" (%s)", u->name, DEFAULT_PROTOCOL);
    }
    /* The AC is assumed to be in the stored state: seed each unit's toggle history. */
    for (int i = 0; i < s_n; i++) {
        irlib_ac_set_prev(i, s_units[i].protocol, s_units[i].model, &s_units[i].st);
        ESP_LOGI(TAG, "#%d \"%s\": %s model %d", i, s_units[i].name, irlib_protocol_name(s_units[i].protocol),
                 s_units[i].model);
    }
}

int ac_count(void)
{
    return s_n;
}

bool ac_get(int idx, ac_unit_t *out)
{
    bool ok = false;
    xSemaphoreTake(s_lock, portMAX_DELAY);
    if (idx >= 0 && idx < s_n) {
        *out = s_units[idx];
        ok = true;
    }
    xSemaphoreGive(s_lock);
    return ok;
}

esp_err_t ac_set_state(int idx, const irlib_ac_state_t *st)
{
    if (!st) {
        return ESP_ERR_INVALID_ARG;
    }
    irlib_ac_state_t s = *st;
    sanitize(&s);
    ac_unit_t u;
    xSemaphoreTake(s_lock, portMAX_DELAY);
    if (idx < 0 || idx >= s_n) {
        xSemaphoreGive(s_lock);
        return ESP_ERR_NOT_FOUND;
    }
    s_units[idx].st = s;
    u = s_units[idx];
    save_locked();
    xSemaphoreGive(s_lock);
    if (!s.power) {
        ac_set_off_timer(idx, 0);
    }
    /* Never hold s_lock while waiting for the IR worker (it may be running off_fire). */
    esp_err_t err = irlib_send_ac(idx, u.protocol, u.model, &u.st);
    ESP_LOGI(TAG, "\"%s\": power=%d mode=%s temp=%.1f fan=%s -> %s", u.name, s.power, ac_mode_name(s.mode),
             (double)s.temp, ac_fan_name(s.fan), esp_err_to_name(err));
    return err;
}

esp_err_t ac_resend(int idx)
{
    ac_unit_t u;
    if (!ac_get(idx, &u)) {
        return ESP_ERR_NOT_FOUND;
    }
    return irlib_send_ac(idx, u.protocol, u.model, &u.st);
}

int ac_configure(int idx, const char *name, int protocol, int16_t model)
{
    if (!protocol_is_ac(protocol)) {
        return -1;
    }
    xSemaphoreTake(s_lock, portMAX_DELAY);
    if (idx == -1) {
        if (s_n >= AC_MAX) {
            xSemaphoreGive(s_lock);
            return -1;
        }
        idx = s_n++;
        memset(&s_units[idx], 0, sizeof(s_units[idx]));
        irlib_ac_default_state(&s_units[idx].st);
        s_units[idx].st.power = false;
        snprintf(s_units[idx].name, sizeof(s_units[idx].name), "AC %d", idx + 1);
    } else if (idx < 0 || idx >= s_n) {
        xSemaphoreGive(s_lock);
        return -1;
    }
    if (name && *name) {
        strlcpy(s_units[idx].name, name, sizeof(s_units[idx].name));
    }
    s_units[idx].protocol = (int16_t)protocol;
    s_units[idx].model = model;
    save_locked();
    xSemaphoreGive(s_lock);
    return idx;
}

esp_err_t ac_remove(int idx)
{
    uint32_t left_s[AC_MAX] = {0};
    xSemaphoreTake(s_lock, portMAX_DELAY);
    if (idx < 0 || idx >= s_n) {
        xSemaphoreGive(s_lock);
        return ESP_ERR_NOT_FOUND;
    }
    if (s_n <= 1) {
        xSemaphoreGive(s_lock);
        return ESP_ERR_INVALID_STATE;
    }
    int old_n = s_n;
    for (int i = 0; i < old_n; i++) {
        left_s[i] = ac_off_timer_remaining_s(i);
    }
    memmove(&s_units[idx], &s_units[idx + 1], sizeof(ac_unit_t) * (s_n - idx - 1));
    s_n--;
    memset(&s_units[s_n], 0, sizeof(s_units[s_n]));
    save_locked();
    /* Shift sleep timers and toggle histories down. */
    for (int i = 0; i < old_n; i++) {
        esp_timer_stop(s_timer[i]);
        s_off_at_us[i] = 0;
    }
    ac_unit_t units[AC_MAX];
    int n = s_n;
    memcpy(units, s_units, sizeof(units));
    xSemaphoreGive(s_lock);
    for (int i = 0; i < old_n; i++) {
        int to = i < idx ? i : i - 1;
        if (i != idx && left_s[i] > 0) {
            uint64_t us = (uint64_t)left_s[i] * 1000000ULL;
            esp_timer_start_once(s_timer[to], us);
            s_off_at_us[to] = esp_timer_get_time() + (int64_t)us;
        }
    }
    for (int i = idx; i < n; i++) {
        irlib_ac_set_prev(i, units[i].protocol, units[i].model, &units[i].st);
    }
    return ESP_OK;
}

esp_err_t ac_try(int protocol, int16_t model, const irlib_ac_state_t *st)
{
    if (!st) {
        return ESP_ERR_INVALID_ARG;
    }
    irlib_ac_state_t s = *st;
    sanitize(&s);
    return irlib_send_ac(-1, protocol, model, &s);
}

void ac_set_off_timer(int idx, uint32_t minutes)
{
    if (idx < 0 || idx >= AC_MAX || !s_timer[idx]) {
        return;
    }
    esp_timer_stop(s_timer[idx]);
    s_off_at_us[idx] = 0;
    if (minutes > 0 && idx < s_n) {
        if (minutes > 24 * 60) {
            minutes = 24 * 60;
        }
        uint64_t us = (uint64_t)minutes * 60ULL * 1000000ULL;
        if (esp_timer_start_once(s_timer[idx], us) == ESP_OK) {
            s_off_at_us[idx] = esp_timer_get_time() + (int64_t)us;
        }
    }
}

uint32_t ac_off_timer_remaining_s(int idx)
{
    if (idx < 0 || idx >= AC_MAX) {
        return 0;
    }
    int64_t at = s_off_at_us[idx];
    int64_t left = at - esp_timer_get_time();
    return (at && left > 0) ? (uint32_t)(left / 1000000) : 0;
}
