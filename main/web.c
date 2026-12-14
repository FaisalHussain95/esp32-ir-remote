#include "web.h"
#include <string.h>
#include <stdio.h>
#include <stdlib.h>
#include <ctype.h>
#include <math.h>
#include <time.h>
#include <sys/param.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_http_server.h"
#include "esp_ota_ops.h"
#include "esp_app_format.h"
#include "esp_app_desc.h"
#include "esp_heap_caps.h"
#include "esp_timer.h"
#include "esp_system.h"
#include "esp_log.h"
#include "nvs_flash.h"
#include "esp_littlefs.h"
#include "mbedtls/base64.h"
#include "cJSON.h"
#include "mdns.h"
#include "app_config.h"
#include "wifi_mgr.h"
#include "irlib.h"
#include "ac.h"
#include "codes.h"
#include "ir.h"
#include "schedule.h"

static const char *TAG = "web";

/* EMBED_FILES main/web/index.html.gz (Vite single-file build, gzip -9): no NUL terminator. */
extern const uint8_t index_html_gz_start[] asm("_binary_index_html_gz_start");
extern const uint8_t index_html_gz_end[] asm("_binary_index_html_gz_end");
/* EMBED_TXTFILES main/web/presets.json: NUL terminated. */
extern const char presets_json_start[] asm("_binary_presets_json_start");
extern const char presets_json_end[] asm("_binary_presets_json_end");

/* Raw codes can be long (AC frames, Flipper raw dumps): bodies are buffered in PSRAM. */
#define MAX_BODY (64 * 1024)

/* Max durations accepted for a raw code. */
#if defined(CODES_RAW_MAX)
#define WEB_RAW_MAX CODES_RAW_MAX
#elif defined(IR_MAX_SEND)
#define WEB_RAW_MAX IR_MAX_SEND
#elif defined(IR_MAX_DURATIONS)
#define WEB_RAW_MAX IR_MAX_DURATIONS
#else
#define WEB_RAW_MAX 1024
#endif

#define MODELS_MAX 64

/* ------------------------------------------------------------------ helpers */

static void *ps_malloc(size_t n)
{
    void *p = heap_caps_malloc(n, MALLOC_CAP_SPIRAM);
    return p ? p : malloc(n);
}

static bool auth_ok(httpd_req_t *r)
{
    app_config_t *c = app_config();
    if (!c->auth_pass[0]) {
        return true;
    }
    char cred[100], expect[160], got[160];
    snprintf(cred, sizeof(cred), "%s:%s", c->auth_user, c->auth_pass);
    strcpy(expect, "Basic ");
    size_t olen = 0;
    mbedtls_base64_encode((unsigned char *)expect + 6, sizeof(expect) - 7, &olen,
                          (const unsigned char *)cred, strlen(cred));
    expect[6 + olen] = 0;
    if (httpd_req_get_hdr_value_str(r, "Authorization", got, sizeof(got)) != ESP_OK) {
        return false;
    }
    return strcmp(got, expect) == 0;
}

static esp_err_t deny(httpd_req_t *r)
{
    httpd_resp_set_status(r, "401 Unauthorized");
    httpd_resp_set_hdr(r, "WWW-Authenticate", "Basic realm=\"IR Remote\"");
    return httpd_resp_sendstr(r, "Authentication required");
}

#define REQUIRE_AUTH(r)        \
    do {                       \
        if (!auth_ok(r)) {     \
            return deny(r);    \
        }                      \
    } while (0)

static esp_err_t send_json(httpd_req_t *r, cJSON *j)
{
    char *s = cJSON_PrintUnformatted(j);
    cJSON_Delete(j);
    httpd_resp_set_type(r, "application/json");
    httpd_resp_set_hdr(r, "Cache-Control", "no-store");
    esp_err_t err = httpd_resp_sendstr(r, s ? s : "{}");
    free(s);
    return err;
}

static esp_err_t send_ok(httpd_req_t *r)
{
    httpd_resp_set_type(r, "application/json");
    httpd_resp_set_hdr(r, "Cache-Control", "no-store");
    return httpd_resp_sendstr(r, "{\"ok\":true}");
}

static esp_err_t send_err(httpd_req_t *r, const char *status, const char *msg)
{
    httpd_resp_set_status(r, status);
    cJSON *j = cJSON_CreateObject();
    cJSON_AddBoolToObject(j, "ok", false);
    cJSON_AddStringToObject(j, "error", msg);
    return send_json(r, j);
}

static esp_err_t send_result(httpd_req_t *r, esp_err_t err)
{
    return err == ESP_OK ? send_ok(r) : send_err(r, "400 Bad Request", esp_err_to_name(err));
}

/* Reads and parses a JSON body. Returns NULL (and has replied) on error. */
static cJSON *read_json(httpd_req_t *r)
{
    if (r->content_len <= 0 || r->content_len > MAX_BODY) {
        send_err(r, "400 Bad Request", "missing or too large body");
        return NULL;
    }
    char *buf = ps_malloc(r->content_len + 1);
    if (!buf) {
        send_err(r, "500 Internal Server Error", "out of memory");
        return NULL;
    }
    int got = 0;
    while (got < (int)r->content_len) {
        int n = httpd_req_recv(r, buf + got, r->content_len - got);
        if (n == HTTPD_SOCK_ERR_TIMEOUT) {
            continue;
        }
        if (n <= 0) {
            free(buf);
            return NULL;
        }
        got += n;
    }
    buf[got] = 0;
    cJSON *j = cJSON_Parse(buf);
    free(buf);
    if (!j) {
        send_err(r, "400 Bad Request", "invalid JSON");
    }
    return j;
}

static const char *jstr(const cJSON *j, const char *k)
{
    cJSON *v = cJSON_GetObjectItem(j, k);
    return cJSON_IsString(v) ? v->valuestring : NULL;
}

static bool jnum(const cJSON *j, const char *k, double *out)
{
    cJSON *v = cJSON_GetObjectItem(j, k);
    if (cJSON_IsNumber(v)) {
        *out = v->valuedouble;
        return true;
    }
    return false;
}

static bool jbool(const cJSON *j, const char *k, bool *out)
{
    cJSON *v = cJSON_GetObjectItem(j, k);
    if (cJSON_IsBool(v)) {
        *out = cJSON_IsTrue(v);
        return true;
    }
    return false;
}

/* Enum field given as a name ("cool") or a number. */
static bool jenum(const cJSON *j, const char *k, int (*from_name)(const char *), int lo, int hi, int *out)
{
    cJSON *v = cJSON_GetObjectItem(j, k);
    int x;
    if (cJSON_IsString(v)) {
        x = from_name(v->valuestring);
        if (x < lo || x > hi) {
            return false;
        }
    } else if (cJSON_IsNumber(v)) {
        x = (int)v->valuedouble;
        if (x < lo || x > hi) {
            return false;
        }
    } else {
        return false;
    }
    *out = x;
    return true;
}

/* 64-bit value: "0x20DF10EF" / "20DF10EF" (hex) or a JSON number. */
static bool jhex64(const cJSON *j, const char *k, uint64_t *out)
{
    cJSON *v = cJSON_GetObjectItem(j, k);
    if (cJSON_IsNumber(v)) {
        if (v->valuedouble < 0) {
            return false;
        }
        *out = (uint64_t)v->valuedouble;
        return true;
    }
    if (!cJSON_IsString(v) || !v->valuestring[0]) {
        return false;
    }
    char *end = NULL;
    unsigned long long x = strtoull(v->valuestring, &end, 16); /* base 16 accepts an optional 0x */
    while (end && isspace((unsigned char)*end)) {
        end++;
    }
    if (!end || *end) {
        return false;
    }
    *out = (uint64_t)x;
    return true;
}

/* 32-bit Flipper field: number, "0x1234", or little-endian bytes "07 00 00 00". */
static bool jflip32(const cJSON *j, const char *k, uint32_t *out)
{
    cJSON *v = cJSON_GetObjectItem(j, k);
    if (cJSON_IsNumber(v)) {
        *out = (uint32_t)v->valuedouble;
        return true;
    }
    if (!cJSON_IsString(v)) {
        return false;
    }
    const char *s = v->valuestring;
    if (strchr(s, ' ')) {
        uint32_t x = 0;
        int i = 0;
        while (*s && i < 4) {
            while (*s == ' ') s++;
            if (!*s) break;
            char *end;
            unsigned long b = strtoul(s, &end, 16);
            if (end == s || b > 255) return false;
            x |= (uint32_t)b << (8 * i++);
            s = end;
        }
        *out = x;
        return true;
    }
    uint64_t x;
    if (!jhex64(j, k, &x)) {
        return false;
    }
    *out = (uint32_t)x;
    return true;
}

static void restart_cb(void *arg)
{
    esp_restart();
}

static void restart_soon(void)
{
    static esp_timer_handle_t t;
    if (!t) {
        const esp_timer_create_args_t a = {.callback = restart_cb, .name = "restart"};
        esp_timer_create(&a, &t);
    }
    esp_timer_start_once(t, 1500000);
}

/* Escape a string into a JSON string literal (quotes included). */
static void json_esc(char *out, size_t len, const char *s)
{
    size_t p = 0;
    out[p++] = '"';
    for (; *s && p + 8 < len; s++) {
        unsigned char c = (unsigned char)*s;
        if (c == '"' || c == '\\') {
            out[p++] = '\\';
            out[p++] = c;
        } else if (c < 0x20) {
            p += snprintf(out + p, len - p, "\\u%04x", c);
        } else {
            out[p++] = c;
        }
    }
    out[p++] = '"';
    out[p] = 0;
}

static const irlib_proto_t *proto_by_id(int id)
{
    const irlib_proto_t *l = NULL;
    int n = irlib_protocols(&l);
    for (int i = 0; i < n; i++) {
        if (l[i].id == id) {
            return &l[i];
        }
    }
    return NULL;
}

static const char *proto_name(int id)
{
    const irlib_proto_t *p = proto_by_id(id);
    return p ? p->name : "UNKNOWN";
}

/* Protocol given as a name ("NEC") or a decode_type_t number. -1 if unknown. */
static int jproto(const cJSON *j, const char *k)
{
    cJSON *v = cJSON_GetObjectItem(j, k);
    if (cJSON_IsString(v)) {
        return irlib_protocol_from_name(v->valuestring);
    }
    if (cJSON_IsNumber(v)) {
        int id = (int)v->valuedouble;
        return proto_by_id(id) ? id : -1;
    }
    return -1;
}

static bool query_param(httpd_req_t *r, const char *key, char *out, size_t len)
{
    char q[128];
    if (httpd_req_get_url_query_str(r, q, sizeof(q)) != ESP_OK) {
        return false;
    }
    return httpd_query_key_value(q, key, out, len) == ESP_OK;
}

/* ------------------------------------------------------------------ pages */

static esp_err_t h_index(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    httpd_resp_set_type(r, "text/html; charset=utf-8");
    httpd_resp_set_hdr(r, "Content-Encoding", "gzip");
    httpd_resp_set_hdr(r, "Cache-Control", "no-cache");
    return httpd_resp_send(r, (const char *)index_html_gz_start, index_html_gz_end - index_html_gz_start);
}

static esp_err_t h_presets(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    httpd_resp_set_type(r, "application/json");
    httpd_resp_set_hdr(r, "Cache-Control", "no-cache");
    /* EMBED_TXTFILES appends a NUL terminator: do not send it. */
    return httpd_resp_send(r, presets_json_start, presets_json_end - presets_json_start - 1);
}

/* Unknown URLs (captive portal probes from phones) go to the UI. */
static esp_err_t h_404(httpd_req_t *r, httpd_err_code_t code)
{
    httpd_resp_set_status(r, "302 Found");
    httpd_resp_set_hdr(r, "Location", wifi_mgr_ap_active() ? "http://192.168.4.1/" : "/");
    return httpd_resp_send(r, NULL, 0);
}

/* ------------------------------------------------------------------ state */

static cJSON *ac_to_json(int idx, const ac_unit_t *u)
{
    cJSON *o = cJSON_CreateObject();
    const irlib_ac_state_t *st = &u->st;
    cJSON_AddNumberToObject(o, "idx", idx);
    cJSON_AddStringToObject(o, "name", u->name);
    cJSON_AddNumberToObject(o, "protocol", u->protocol);
    cJSON_AddStringToObject(o, "protocol_name", proto_name(u->protocol));
    cJSON_AddNumberToObject(o, "model", u->model);
    const char *mname = irlib_model_name(u->protocol, u->model);
    if (mname) {
        cJSON_AddStringToObject(o, "model_name", mname);
    }
    cJSON *s = cJSON_AddObjectToObject(o, "state");
    cJSON_AddBoolToObject(s, "power", st->power);
    cJSON_AddStringToObject(s, "mode", ac_mode_name(st->mode));
    cJSON_AddNumberToObject(s, "temp", st->temp);
    cJSON_AddBoolToObject(s, "celsius", st->celsius);
    cJSON_AddStringToObject(s, "fan", ac_fan_name(st->fan));
    cJSON_AddStringToObject(s, "swingv", ac_swingv_name(st->swingv));
    cJSON_AddStringToObject(s, "swingh", ac_swingh_name(st->swingh));
    cJSON_AddBoolToObject(s, "quiet", st->quiet);
    cJSON_AddBoolToObject(s, "turbo", st->turbo);
    cJSON_AddBoolToObject(s, "econo", st->econo);
    cJSON_AddBoolToObject(s, "light", st->light);
    cJSON_AddBoolToObject(s, "filter", st->filter);
    cJSON_AddBoolToObject(s, "clean", st->clean);
    cJSON_AddBoolToObject(s, "beep", st->beep);
    cJSON_AddNumberToObject(s, "sleep", st->sleep);
    cJSON_AddNumberToObject(o, "off_timer_s", ac_off_timer_remaining_s(idx));
    return o;
}

static esp_err_t h_state(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    cJSON *root = cJSON_CreateObject();
    cJSON *acs = cJSON_AddArrayToObject(root, "acs");
    int nac = ac_count();
    for (int i = 0; i < nac; i++) {
        ac_unit_t u;
        if (ac_get(i, &u)) {
            cJSON_AddItemToArray(acs, ac_to_json(i, &u));
        }
    }

    cJSON_AddBoolToObject(root, "learn", codes_learn_enabled());
    cJSON_AddBoolToObject(root, "has_rx", ir_has_receiver());
    static capture_t cap; /* only touched from the httpd task */
    if (ir_has_receiver() && codes_last_capture(&cap)) {
        cJSON *c = cJSON_AddObjectToObject(root, "capture");
        cJSON_AddNumberToObject(c, "seq", cap.seq);
        cJSON_AddNumberToObject(c, "n", cap.n);
    }

    const esp_app_desc_t *app = esp_app_get_description();
    app_config_t *cfg = app_config();
    char ip[20], ssid[33], tbuf[32] = "";
    wifi_mgr_get_ip(ip, sizeof(ip));
    wifi_mgr_get_ssid(ssid, sizeof(ssid));
    if (schedule_time_valid()) {
        time_t now = time(NULL);
        struct tm tm;
        localtime_r(&now, &tm);
        strftime(tbuf, sizeof(tbuf), "%a %Y-%m-%d %H:%M", &tm);
    }
    size_t fs_total = 0, fs_used = 0;
    codes_storage_info(&fs_total, &fs_used);

    cJSON *d = cJSON_AddObjectToObject(root, "device");
    cJSON_AddStringToObject(d, "name", cfg->name);
    cJSON_AddStringToObject(d, "friendly", cfg->friendly);
    cJSON_AddStringToObject(d, "tz", cfg->tz);
    cJSON_AddStringToObject(d, "auth_user", cfg->auth_user);
    cJSON_AddBoolToObject(d, "auth", cfg->auth_pass[0] != 0);
    cJSON_AddStringToObject(d, "version", app->version);
    cJSON_AddStringToObject(d, "idf", app->idf_ver);
    cJSON_AddStringToObject(d, "ip", ip);
    cJSON_AddStringToObject(d, "ssid", ssid);
    cJSON_AddNumberToObject(d, "rssi", wifi_mgr_rssi());
    cJSON_AddBoolToObject(d, "ap", wifi_mgr_ap_active());
    cJSON_AddStringToObject(d, "ap_ssid", wifi_mgr_ap_ssid());
    cJSON_AddNumberToObject(d, "uptime_s", (double)(esp_timer_get_time() / 1000000));
    cJSON_AddNumberToObject(d, "heap", heap_caps_get_free_size(MALLOC_CAP_INTERNAL));
    cJSON_AddNumberToObject(d, "psram", heap_caps_get_free_size(MALLOC_CAP_SPIRAM));
    cJSON_AddStringToObject(d, "time", tbuf);
    cJSON_AddNumberToObject(d, "codes", codes_count());
    cJSON_AddNumberToObject(d, "codes_max", CODES_MAX);
    cJSON_AddNumberToObject(d, "fs_total", fs_total);
    cJSON_AddNumberToObject(d, "fs_used", fs_used);
    return send_json(r, root);
}

/* ------------------------------------------------------------------ protocols */

static esp_err_t h_protocols(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    const irlib_proto_t *l = NULL;
    int n = irlib_protocols(&l);
    httpd_resp_set_type(r, "application/json");
    httpd_resp_set_hdr(r, "Cache-Control", "max-age=300");
    httpd_resp_send_chunk(r, "[", 1);
    char buf[160], name[64];
    for (int i = 0; i < n; i++) {
        json_esc(name, sizeof(name), l[i].name);
        snprintf(buf, sizeof(buf), "%s{\"id\":%d,\"name\":%s,\"ac\":%s,\"state\":%s,\"bits\":%u}",
                 i ? "," : "", (int)l[i].id, name, l[i].ac ? "true" : "false",
                 l[i].state ? "true" : "false", (unsigned)l[i].bits);
        httpd_resp_send_chunk(r, buf, HTTPD_RESP_USE_STRLEN);
    }
    httpd_resp_send_chunk(r, "]", 1);
    return httpd_resp_send_chunk(r, NULL, 0);
}

/* ------------------------------------------------------------------ AC */

static void ac_state_from_json(const cJSON *j, irlib_ac_state_t *st)
{
    bool b;
    double v;
    int e;
    if (jbool(j, "celsius", &b)) st->celsius = b;
    if (jbool(j, "power", &b)) st->power = b;
    if (jenum(j, "mode", ac_mode_from_name, 0, 4, &e)) st->mode = (int8_t)e;
    if (jenum(j, "fan", ac_fan_from_name, 0, 6, &e)) st->fan = (int8_t)e;
    if (jenum(j, "swingv", ac_swingv_from_name, -1, 6, &e)) st->swingv = (int8_t)e;
    if (jenum(j, "swingh", ac_swingh_from_name, -1, 6, &e)) st->swingh = (int8_t)e;
    if (jnum(j, "temp", &v) && isfinite(v)) {
        float lo = st->celsius ? 10.0f : 50.0f, hi = st->celsius ? 32.0f : 90.0f;
        float t = roundf((float)v * 2.0f) / 2.0f; /* 0.5 degree resolution */
        st->temp = t < lo ? lo : (t > hi ? hi : t);
    }
    if (jbool(j, "quiet", &b)) st->quiet = b;
    if (jbool(j, "turbo", &b)) st->turbo = b;
    if (jbool(j, "econo", &b)) st->econo = b;
    if (jbool(j, "light", &b)) st->light = b;
    if (jbool(j, "filter", &b)) st->filter = b;
    if (jbool(j, "clean", &b)) st->clean = b;
    if (jbool(j, "beep", &b)) st->beep = b;
    if (jnum(j, "sleep", &v)) st->sleep = v < 0 ? -1 : (int16_t)MIN(v, 1440);
}

static int jidx(const cJSON *j)
{
    double v;
    return jnum(j, "idx", &v) ? (int)v : -2;
}

static esp_err_t h_ac(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    cJSON *j = read_json(r);
    if (!j) {
        return ESP_OK;
    }
    int idx = jidx(j);
    if (idx == -2) {
        idx = 0;
    }
    ac_unit_t u;
    if (!ac_get(idx, &u)) {
        cJSON_Delete(j);
        return send_err(r, "404 Not Found", "no such AC unit");
    }
    esp_err_t err;
    if (cJSON_IsTrue(cJSON_GetObjectItem(j, "resend"))) {
        err = ac_resend(idx);
    } else {
        if (cJSON_IsTrue(cJSON_GetObjectItem(j, "toggle"))) {
            u.st.power = !u.st.power;
        }
        ac_state_from_json(j, &u.st);
        err = ac_set_state(idx, &u.st);
    }
    cJSON_Delete(j);
    if (err != ESP_OK) {
        return send_err(r, "500 Internal Server Error", esp_err_to_name(err));
    }
    cJSON *root = cJSON_CreateObject();
    cJSON_AddBoolToObject(root, "ok", true);
    if (ac_get(idx, &u)) {
        cJSON_AddItemToObject(root, "ac", ac_to_json(idx, &u));
    }
    return send_json(r, root);
}

/* Model given as a number, a name ("GE6711AR2853M"), or null/absent (-1 = default). */
static int16_t jmodel(const cJSON *j, int16_t dflt)
{
    cJSON *v = cJSON_GetObjectItem(j, "model");
    if (cJSON_IsNumber(v)) {
        return (int16_t)v->valuedouble;
    }
    if (cJSON_IsString(v)) {
        return v->valuestring[0] ? irlib_model_from_name(v->valuestring) : -1;
    }
    if (cJSON_IsNull(v)) {
        return -1;
    }
    return dflt;
}

static esp_err_t h_ac_config(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    cJSON *j = read_json(r);
    if (!j) {
        return ESP_OK;
    }
    int idx = jidx(j);
    if (idx < -1) {
        idx = -1;
    }
    ac_unit_t cur;
    memset(&cur, 0, sizeof(cur));
    cur.protocol = -1;
    cur.model = -1;
    if (idx >= 0 && !ac_get(idx, &cur)) {
        cJSON_Delete(j);
        return send_err(r, "404 Not Found", "no such AC unit");
    }
    char name[sizeof(cur.name)];
    const char *s = jstr(j, "name");
    strlcpy(name, (s && s[0]) ? s : (cur.name[0] ? cur.name : "Air conditioner"), sizeof(name));
    int proto = cur.protocol;
    if (cJSON_GetObjectItem(j, "protocol")) {
        proto = jproto(j, "protocol");
    }
    const irlib_proto_t *p = proto_by_id(proto);
    if (!p || !p->ac) {
        cJSON_Delete(j);
        return send_err(r, "400 Bad Request", "unknown or non-AC protocol");
    }
    int16_t model = jmodel(j, proto == cur.protocol ? cur.model : -1);
    cJSON_Delete(j);
    int res = ac_configure(idx, name, proto, model);
    if (res < 0) {
        return send_err(r, "400 Bad Request", idx < 0 ? "too many AC units" : "cannot configure unit");
    }
    cJSON *o = cJSON_CreateObject();
    cJSON_AddBoolToObject(o, "ok", true);
    cJSON_AddNumberToObject(o, "idx", res);
    return send_json(r, o);
}

static esp_err_t h_ac_remove(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    cJSON *j = read_json(r);
    if (!j) {
        return ESP_OK;
    }
    int idx = jidx(j);
    cJSON_Delete(j);
    if (idx < 0) {
        return send_err(r, "400 Bad Request", "idx required");
    }
    esp_err_t err = ac_remove(idx);
    if (err == ESP_ERR_INVALID_STATE) {
        return send_err(r, "409 Conflict", "cannot remove the last AC unit");
    }
    return send_result(r, err);
}

/* Brand finder: send one frame with a protocol without saving anything. */
static esp_err_t h_ac_try(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    cJSON *j = read_json(r);
    if (!j) {
        return ESP_OK;
    }
    int proto = jproto(j, "protocol");
    const irlib_proto_t *p = proto_by_id(proto);
    if (!p || !p->ac) {
        cJSON_Delete(j);
        return send_err(r, "400 Bad Request", "unknown or non-AC protocol");
    }
    irlib_ac_state_t st;
    irlib_ac_default_state(&st);
    ac_state_from_json(j, &st);
    int16_t model = jmodel(j, -1);
    cJSON_Delete(j);
    return send_result(r, ac_try(proto, model, &st));
}

static esp_err_t h_ac_timer(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    cJSON *j = read_json(r);
    if (!j) {
        return ESP_OK;
    }
    int idx = jidx(j);
    if (idx == -2) {
        idx = 0;
    }
    double m = 0;
    jnum(j, "minutes", &m);
    cJSON_Delete(j);
    if (idx < 0 || idx >= ac_count()) {
        return send_err(r, "404 Not Found", "no such AC unit");
    }
    ac_set_off_timer(idx, m > 0 ? (uint32_t)MIN(m, 24 * 60) : 0);
    return send_ok(r);
}

static esp_err_t h_ac_models(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    char pname[40];
    if (!query_param(r, "protocol", pname, sizeof(pname))) {
        return send_err(r, "400 Bad Request", "protocol required");
    }
    int proto = irlib_protocol_from_name(pname);
    if (proto < 0) {
        return send_err(r, "404 Not Found", "unknown protocol");
    }
    int16_t ids[MODELS_MAX];
    const char *names[MODELS_MAX];
    int n = irlib_ac_models(proto, ids, names, MODELS_MAX);
    cJSON *arr = cJSON_CreateArray();
    for (int i = 0; i < n && i < MODELS_MAX; i++) {
        cJSON *o = cJSON_CreateObject();
        cJSON_AddNumberToObject(o, "id", ids[i]);
        cJSON_AddStringToObject(o, "name", names[i] ? names[i] : "");
        cJSON_AddItemToArray(arr, o);
    }
    return send_json(r, arr);
}

/* ------------------------------------------------------------------ learn */

static esp_err_t h_learn(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    cJSON *j = read_json(r);
    if (!j) {
        return ESP_OK;
    }
    if (!ir_has_receiver()) {
        cJSON_Delete(j);
        return send_err(r, "409 Conflict", "no IR receiver configured");
    }
    codes_set_learn(cJSON_IsTrue(cJSON_GetObjectItem(j, "enabled")));
    cJSON_Delete(j);
    return send_ok(r);
}

static esp_err_t h_capture(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    static capture_t cap;
    if (!codes_last_capture(&cap)) {
        return send_err(r, "404 Not Found", "nothing captured yet");
    }
    httpd_resp_set_type(r, "application/json");
    httpd_resp_set_hdr(r, "Cache-Control", "no-store");
    char buf[64];
    snprintf(buf, sizeof(buf), "{\"seq\":%lu,\"n\":%u,\"raw\":[", (unsigned long)cap.seq, (unsigned)cap.n);
    httpd_resp_send_chunk(r, buf, HTTPD_RESP_USE_STRLEN);
    for (int i = 0; i < (int)cap.n; i++) {
        snprintf(buf, sizeof(buf), i ? ",%lu" : "%lu", (unsigned long)cap.raw[i]);
        httpd_resp_send_chunk(r, buf, HTTPD_RESP_USE_STRLEN);
    }
    httpd_resp_send_chunk(r, "]}", 2);
    return httpd_resp_send_chunk(r, NULL, 0);
}

/* ------------------------------------------------------------------ codes */

/* Streams the code list; with_raw adds the raw timings (backup / export). */
static esp_err_t stream_codes(httpd_req_t *r, bool with_raw)
{
    code_info_t *list = ps_malloc(sizeof(code_info_t) * CODES_MAX);
    uint16_t *raw = with_raw ? ps_malloc(WEB_RAW_MAX * sizeof(uint16_t)) : NULL;
    if (!list || (with_raw && !raw)) {
        free(list);
        free(raw);
        return send_err(r, "500 Internal Server Error", "out of memory");
    }
    int n = codes_list(list, CODES_MAX);
    httpd_resp_set_type(r, "application/json");
    httpd_resp_set_hdr(r, "Cache-Control", "no-store");
    if (with_raw) {
        httpd_resp_set_hdr(r, "Content-Disposition", "attachment; filename=\"ir-codes.json\"");
    }
    httpd_resp_send_chunk(r, "[", 1);
    /* Accumulate small items into one chunk to limit the number of TCP writes. */
    char *out = ps_malloc(2048);
    size_t olen = 0;
    char buf[512], name[80], dev[64], pname[48];
    if (!out) {
        free(list);
        free(raw);
        return httpd_resp_send_chunk(r, NULL, 0);
    }
#define FLUSH()                                       \
    do {                                              \
        if (olen) {                                   \
            httpd_resp_send_chunk(r, out, olen);      \
            olen = 0;                                 \
        }                                             \
    } while (0)
#define PUT(s)                                        \
    do {                                              \
        size_t _l = strlen(s);                        \
        if (olen + _l > 2048) FLUSH();                \
        memcpy(out + olen, (s), _l);                  \
        olen += _l;                                   \
    } while (0)
    for (int i = 0; i < n; i++) {
        const code_info_t *c = &list[i];
        bool is_raw = c->kind == CODE_RAW;
        json_esc(name, sizeof(name), c->name);
        json_esc(dev, sizeof(dev), c->device);
        json_esc(pname, sizeof(pname), is_raw ? "" : proto_name(c->protocol));
        snprintf(buf, sizeof(buf),
                 "%s{\"id\":%d,\"name\":%s,\"device\":%s,\"kind\":\"%s\",\"protocol\":%s,\"bits\":%u,"
                 "\"value\":\"0x%llX\",\"repeat\":%u,\"khz\":%u,\"n\":%u",
                 i ? "," : "", c->id, name, dev, is_raw ? "raw" : "proto", pname, (unsigned)c->bits,
                 (unsigned long long)c->value, (unsigned)c->repeat, (unsigned)(c->khz ? c->khz : 38),
                 (unsigned)c->n);
        PUT(buf);
        if (with_raw && is_raw) {
            size_t rn = WEB_RAW_MAX;
            if (codes_get_raw(c->id, raw, &rn) == ESP_OK) {
                PUT(",\"raw\":[");
                for (size_t k = 0; k < rn; k++) {
                    snprintf(buf, sizeof(buf), k ? ",%u" : "%u", (unsigned)raw[k]);
                    PUT(buf);
                }
                PUT("]");
            }
        }
        PUT("}");
    }
    PUT("]");
    FLUSH();
#undef PUT
#undef FLUSH
    free(out);
    free(list);
    free(raw);
    return httpd_resp_send_chunk(r, NULL, 0);
}

static esp_err_t h_codes_list(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    return stream_codes(r, false);
}

static esp_err_t h_codes_export(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    return stream_codes(r, true);
}

/* Builds a code from one of the JSON forms:
 *   {protocol, value:"0x..", bits?, repeat?}
 *   {raw:[..], khz?, repeat?}            (signed durations accepted)
 *   {flipper:{protocol, address, command}}
 *   {from_capture:true}
 * plus name/device. *raw is allocated (caller frees). Returns an error message or NULL. */
static const char *code_from_json(const cJSON *j, code_info_t *c, uint16_t **raw)
{
    memset(c, 0, sizeof(*c));
    *raw = NULL;
    const char *s;
    double v;
    if ((s = jstr(j, "name"))) strlcpy(c->name, s, sizeof(c->name));
    if ((s = jstr(j, "device"))) strlcpy(c->device, s, sizeof(c->device));
    bool has_rep = jnum(j, "repeat", &v);
    c->repeat = has_rep ? (uint8_t)MIN(5, MAX(0, v)) : 0;

    if (cJSON_IsTrue(cJSON_GetObjectItem(j, "from_capture"))) {
        static capture_t cap;
        if (!codes_last_capture(&cap) || cap.n == 0) {
            return "nothing captured yet";
        }
        size_t n = MIN((size_t)cap.n, (size_t)WEB_RAW_MAX);
        *raw = ps_malloc(n * sizeof(uint16_t));
        if (!*raw) return "out of memory";
        for (size_t i = 0; i < n; i++) {
            unsigned long d = cap.raw[i];
            (*raw)[i] = d > 65535 ? 65535 : (uint16_t)d;
        }
        c->kind = CODE_RAW;
        c->khz = 38;
        c->n = n;
        return NULL;
    }

    cJSON *fl = cJSON_GetObjectItem(j, "flipper");
    if (cJSON_IsObject(fl)) {
        const char *fp = jstr(fl, "protocol");
        uint32_t addr = 0, cmd = 0;
        if (!fp || !jflip32(fl, "address", &addr) || !jflip32(fl, "command", &cmd)) {
            return "flipper needs protocol, address and command";
        }
        int proto = -1;
        uint64_t value = 0;
        uint16_t bits = 0, rep = 0;
        if (irlib_from_flipper(fp, addr, cmd, &proto, &value, &bits, &rep) != ESP_OK) {
            return "unsupported Flipper protocol";
        }
        c->kind = CODE_PROTO;
        c->protocol = proto;
        c->value = value;
        c->bits = bits;
        if (!has_rep) c->repeat = (uint8_t)MIN(5, rep);
        return NULL;
    }

    cJSON *arr = cJSON_GetObjectItem(j, "raw");
    if (cJSON_IsArray(arr)) {
        int n = cJSON_GetArraySize(arr);
        if (n < 4 || n > WEB_RAW_MAX) {
            return n < 4 ? "raw needs at least 4 durations (us)" : "raw code too long";
        }
        *raw = ps_malloc(n * sizeof(uint16_t));
        if (!*raw) return "out of memory";
        int i = 0;
        cJSON *it;
        cJSON_ArrayForEach(it, arr)
        {
            if (!cJSON_IsNumber(it)) {
                free(*raw);
                *raw = NULL;
                return "raw durations must be numbers";
            }
            double d = fabs(it->valuedouble); /* accept signed (ESPHome / Flipper style) dumps */
            (*raw)[i++] = d > 65535 ? 65535 : (uint16_t)d;
        }
        c->kind = CODE_RAW;
        c->n = n;
        c->khz = 38;
        if (jnum(j, "khz", &v) && v > 0) {
            if (v > 1000) v /= 1000.0; /* tolerate Hz */
            c->khz = (uint16_t)MIN(100, MAX(10, v + 0.5));
        }
        return NULL;
    }

    if (cJSON_GetObjectItem(j, "protocol")) {
        int proto = jproto(j, "protocol");
        const irlib_proto_t *p = proto_by_id(proto);
        if (!p) {
            return "unknown protocol";
        }
        if (p->state) {
            return "this protocol needs a full AC state: use the Climate tab";
        }
        uint64_t value;
        if (!jhex64(j, "value", &value)) {
            return "value must be a hex string like \"0x20DF10EF\"";
        }
        double b;
        uint16_t bits = jnum(j, "bits", &b) && b > 0 ? (uint16_t)b : p->bits;
        if (bits == 0 || bits > 64) {
            return "bits must be 1..64";
        }
        c->kind = CODE_PROTO;
        c->protocol = proto;
        c->value = value;
        c->bits = bits;
        return NULL;
    }
    return "need protocol+value, raw, flipper or from_capture";
}

static esp_err_t h_codes_add(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    cJSON *j = read_json(r);
    if (!j) {
        return ESP_OK;
    }
    code_info_t c;
    uint16_t *raw;
    const char *e = code_from_json(j, &c, &raw);
    cJSON_Delete(j);
    if (e) {
        return send_err(r, "400 Bad Request", e);
    }
    if (!c.name[0]) strlcpy(c.name, "Button", sizeof(c.name));
    if (!c.device[0]) strlcpy(c.device, "Other", sizeof(c.device));
    int id = codes_add(&c, raw);
    free(raw);
    if (id < 0) {
        return send_err(r, "507 Insufficient Storage", "library full or storage error");
    }
    cJSON *o = cJSON_CreateObject();
    cJSON_AddBoolToObject(o, "ok", true);
    cJSON_AddNumberToObject(o, "id", id);
    return send_json(r, o);
}

/* {id} sends a stored code; any code body sends without saving. */
static esp_err_t h_codes_send(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    cJSON *j = read_json(r);
    if (!j) {
        return ESP_OK;
    }
    double id;
    esp_err_t err;
    if (jnum(j, "id", &id)) {
        cJSON_Delete(j);
        err = codes_send((int)id);
    } else {
        code_info_t c;
        uint16_t *raw;
        const char *e = code_from_json(j, &c, &raw);
        cJSON_Delete(j);
        if (e) {
            return send_err(r, "400 Bad Request", e);
        }
        err = codes_send_info(&c, raw);
        free(raw);
    }
    return send_result(r, err);
}

static esp_err_t h_codes_update(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    cJSON *j = read_json(r);
    if (!j) {
        return ESP_OK;
    }
    double id = -1, rep = -1;
    jnum(j, "id", &id);
    jnum(j, "repeat", &rep); /* -1 keeps the current value */
    esp_err_t err = codes_update_meta((int)id, jstr(j, "name"), jstr(j, "device"),
                                      rep < 0 ? -1 : (int)MIN(5, rep));
    cJSON_Delete(j);
    return send_result(r, err);
}

/* {id} deletes one code, {device} deletes a whole device. */
static esp_err_t h_codes_delete(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    cJSON *j = read_json(r);
    if (!j) {
        return ESP_OK;
    }
    double id;
    const char *dev = jstr(j, "device");
    int deleted = 0;
    if (jnum(j, "id", &id)) {
        deleted = codes_delete((int)id) == ESP_OK;
    } else if (dev) {
        code_info_t *list = ps_malloc(sizeof(code_info_t) * CODES_MAX);
        int n = list ? codes_list(list, CODES_MAX) : 0;
        for (int i = 0; i < n; i++) {
            if (strcmp(list[i].device, dev) == 0) {
                deleted += codes_delete(list[i].id) == ESP_OK;
            }
        }
        free(list);
    }
    cJSON_Delete(j);
    cJSON *o = cJSON_CreateObject();
    cJSON_AddBoolToObject(o, "ok", deleted > 0);
    cJSON_AddNumberToObject(o, "deleted", deleted);
    return send_json(r, o);
}

/* ------------------------------------------------------------------ schedules */

static esp_err_t h_sched_get(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    sched_t items[SCHED_MAX];
    int n = schedule_get(items);
    cJSON *arr = cJSON_CreateArray();
    for (int i = 0; i < n; i++) {
        cJSON *o = cJSON_CreateObject();
        cJSON_AddBoolToObject(o, "enabled", items[i].enabled);
        cJSON_AddNumberToObject(o, "hour", items[i].hour);
        cJSON_AddNumberToObject(o, "minute", items[i].minute);
        cJSON_AddNumberToObject(o, "days", items[i].days);
        cJSON_AddNumberToObject(o, "action", items[i].action);
        cJSON_AddNumberToObject(o, "ac_idx", items[i].ac_idx);
        cJSON_AddStringToObject(o, "mode", ac_mode_name(items[i].mode));
        cJSON_AddNumberToObject(o, "temp", items[i].temp);
        cJSON_AddStringToObject(o, "fan", ac_fan_name(items[i].fan));
        cJSON_AddNumberToObject(o, "code_id", items[i].code_id);
        cJSON_AddItemToArray(arr, o);
    }
    return send_json(r, arr);
}

static esp_err_t h_sched_set(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    cJSON *j = read_json(r);
    if (!j) {
        return ESP_OK;
    }
    if (!cJSON_IsArray(j) || cJSON_GetArraySize(j) > SCHED_MAX) {
        cJSON_Delete(j);
        return send_err(r, "400 Bad Request", "expected an array of up to 16 schedules");
    }
    sched_t items[SCHED_MAX];
    memset(items, 0, sizeof(items));
    int n = 0;
    cJSON *o;
    cJSON_ArrayForEach(o, j)
    {
        sched_t *s = &items[n++];
        double v;
        int e;
        s->enabled = cJSON_IsTrue(cJSON_GetObjectItem(o, "enabled"));
        s->hour = jnum(o, "hour", &v) ? (uint8_t)MIN(23, MAX(0, v)) : 0;
        s->minute = jnum(o, "minute", &v) ? (uint8_t)MIN(59, MAX(0, v)) : 0;
        s->days = jnum(o, "days", &v) ? ((uint8_t)v & 0x7F) : 0x7F;
        s->action = jnum(o, "action", &v) ? (uint8_t)MIN(2, MAX(0, v)) : 0;
        s->ac_idx = jnum(o, "ac_idx", &v) ? (uint8_t)MIN(AC_MAX - 1, MAX(0, v)) : 0;
        s->mode = jenum(o, "mode", ac_mode_from_name, 0, 4, &e) ? e : 1 /* cool */;
        s->temp = jnum(o, "temp", &v) ? (uint8_t)MIN(32, MAX(16, v)) : 24;
        s->fan = jenum(o, "fan", ac_fan_from_name, 0, 6, &e) ? e : 0 /* auto */;
        s->code_id = jnum(o, "code_id", &v) ? (int16_t)v : -1;
    }
    cJSON_Delete(j);
    esp_err_t err = schedule_set(items, n);
    return err == ESP_OK ? send_ok(r) : send_err(r, "500 Internal Server Error", esp_err_to_name(err));
}

/* ------------------------------------------------------------------ wifi & settings */

static esp_err_t h_wifi_scan(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    static wifi_net_t nets[20];
    int n = wifi_mgr_scan(nets, 20);
    cJSON *arr = cJSON_CreateArray();
    for (int i = 0; i < n; i++) {
        cJSON *o = cJSON_CreateObject();
        cJSON_AddStringToObject(o, "ssid", nets[i].ssid);
        cJSON_AddNumberToObject(o, "rssi", nets[i].rssi);
        cJSON_AddBoolToObject(o, "secure", nets[i].secure);
        cJSON_AddItemToArray(arr, o);
    }
    return send_json(r, arr);
}

static esp_err_t h_wifi_set(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    cJSON *j = read_json(r);
    if (!j) {
        return ESP_OK;
    }
    const char *ssid = jstr(j, "ssid");
    const char *pass = jstr(j, "password");
    if (!ssid || !ssid[0] || strlen(ssid) > 32 || (pass && strlen(pass) > 64)) {
        cJSON_Delete(j);
        return send_err(r, "400 Bad Request", "invalid SSID or password");
    }
    char s[33], p[65] = "";
    strlcpy(s, ssid, sizeof(s));
    if (pass) {
        strlcpy(p, pass, sizeof(p));
    }
    cJSON_Delete(j);
    send_ok(r);
    vTaskDelay(pdMS_TO_TICKS(300)); /* let the reply leave before the radio switches */
    wifi_mgr_set_credentials(s, p);
    return ESP_OK;
}

static esp_err_t h_wifi_forget(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    send_ok(r);
    vTaskDelay(pdMS_TO_TICKS(300));
    wifi_mgr_forget();
    return ESP_OK;
}

static esp_err_t h_settings(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    cJSON *j = read_json(r);
    if (!j) {
        return ESP_OK;
    }
    app_config_t *c = app_config();
    const char *s;
    if ((s = jstr(j, "name")) && s[0]) {
        strlcpy(c->name, s, sizeof(c->name));
        mdns_hostname_set(c->name);
    }
    if ((s = jstr(j, "friendly")) && s[0]) strlcpy(c->friendly, s, sizeof(c->friendly));
    if ((s = jstr(j, "tz")) && s[0]) {
        strlcpy(c->tz, s, sizeof(c->tz));
        setenv("TZ", c->tz, 1);
        tzset();
    }
    if ((s = jstr(j, "auth_user")) && s[0]) strlcpy(c->auth_user, s, sizeof(c->auth_user));
    if ((s = jstr(j, "auth_pass"))) strlcpy(c->auth_pass, s, sizeof(c->auth_pass)); /* "" disables auth */
    cJSON_Delete(j);
    esp_err_t err = app_config_save();
    return err == ESP_OK ? send_ok(r) : send_err(r, "500 Internal Server Error", esp_err_to_name(err));
}

/* ------------------------------------------------------------------ system */

static esp_err_t h_restart(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    restart_soon();
    return send_ok(r);
}

static esp_err_t h_factory_reset(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    cJSON *j = read_json(r);
    if (!j) {
        return ESP_OK;
    }
    bool confirm = cJSON_IsTrue(cJSON_GetObjectItem(j, "confirm"));
    bool keep_codes = cJSON_IsTrue(cJSON_GetObjectItem(j, "keep_codes"));
    cJSON_Delete(j);
    if (!confirm) {
        return send_err(r, "400 Bad Request", "confirm required");
    }
    ESP_LOGW(TAG, "Factory reset (keep codes: %d)", keep_codes);
    nvs_flash_deinit();
    nvs_flash_erase();
    if (!keep_codes) {
        esp_littlefs_format("storage");
    }
    restart_soon();
    return send_ok(r);
}

/* Browser OTA: POST the raw ir-remote-*.ota.bin as the request body. */
static esp_err_t h_ota(httpd_req_t *r)
{
    REQUIRE_AUTH(r);
    const esp_partition_t *part = esp_ota_get_next_update_partition(NULL);
    if (!part || r->content_len <= 0 || (size_t)r->content_len > part->size) {
        return send_err(r, "400 Bad Request", "missing or too large firmware");
    }
    char *buf = malloc(4096);
    if (!buf) {
        return send_err(r, "500 Internal Server Error", "out of memory");
    }
    esp_ota_handle_t oh = 0;
    bool started = false;
    int remaining = r->content_len, have = 0;
    const char *fail = NULL;
    const size_t desc_off = sizeof(esp_image_header_t) + sizeof(esp_image_segment_header_t);

    ESP_LOGI(TAG, "OTA: receiving %d bytes into %s", (int)r->content_len, part->label);
    while (remaining > 0 && !fail) {
        int n = httpd_req_recv(r, buf + have, MIN(remaining, 4096 - have));
        if (n == HTTPD_SOCK_ERR_TIMEOUT) {
            continue;
        }
        if (n <= 0) {
            fail = "connection lost";
            break;
        }
        remaining -= n;
        have += n;
        if (!started) {
            /* Wait for the app descriptor, then check this is an app image (not factory.bin). */
            if (have < (int)(desc_off + sizeof(esp_app_desc_t)) && remaining > 0) {
                continue;
            }
            const esp_app_desc_t *d = (const esp_app_desc_t *)(buf + desc_off);
            if (have < (int)(desc_off + sizeof(esp_app_desc_t)) || d->magic_word != ESP_APP_DESC_MAGIC_WORD) {
                fail = "not an app image: upload the .ota.bin, not the .factory.bin";
                break;
            }
            ESP_LOGI(TAG, "OTA: new version %s", d->version);
            if (esp_ota_begin(part, OTA_WITH_SEQUENTIAL_WRITES, &oh) != ESP_OK) {
                fail = "esp_ota_begin failed";
                break;
            }
            started = true;
        }
        if (esp_ota_write(oh, buf, have) != ESP_OK) {
            fail = "flash write failed";
            break;
        }
        have = 0;
    }
    free(buf);
    if (fail) {
        if (started) {
            esp_ota_abort(oh);
        }
        ESP_LOGE(TAG, "OTA failed: %s", fail);
        return send_err(r, "400 Bad Request", fail);
    }
    if (esp_ota_end(oh) != ESP_OK) {
        return send_err(r, "400 Bad Request", "image verification failed");
    }
    if (esp_ota_set_boot_partition(part) != ESP_OK) {
        return send_err(r, "500 Internal Server Error", "cannot set boot partition");
    }
    ESP_LOGI(TAG, "OTA done, restarting");
    restart_soon();
    return send_ok(r);
}

/* ------------------------------------------------------------------ server */

esp_err_t web_start(void)
{
    static const httpd_uri_t uris[] = {
        {.uri = "/", .method = HTTP_GET, .handler = h_index},
        {.uri = "/presets.json", .method = HTTP_GET, .handler = h_presets},
        {.uri = "/api/state", .method = HTTP_GET, .handler = h_state},
        {.uri = "/api/protocols", .method = HTTP_GET, .handler = h_protocols},
        {.uri = "/api/ac", .method = HTTP_POST, .handler = h_ac},
        {.uri = "/api/ac/config", .method = HTTP_POST, .handler = h_ac_config},
        {.uri = "/api/ac/remove", .method = HTTP_POST, .handler = h_ac_remove},
        {.uri = "/api/ac/try", .method = HTTP_POST, .handler = h_ac_try},
        {.uri = "/api/ac/timer", .method = HTTP_POST, .handler = h_ac_timer},
        {.uri = "/api/ac/models", .method = HTTP_GET, .handler = h_ac_models},
        {.uri = "/api/learn", .method = HTTP_POST, .handler = h_learn},
        {.uri = "/api/capture", .method = HTTP_GET, .handler = h_capture},
        {.uri = "/api/codes", .method = HTTP_GET, .handler = h_codes_list},
        {.uri = "/api/codes", .method = HTTP_POST, .handler = h_codes_add},
        {.uri = "/api/codes/export", .method = HTTP_GET, .handler = h_codes_export},
        {.uri = "/api/codes/send", .method = HTTP_POST, .handler = h_codes_send},
        {.uri = "/api/codes/update", .method = HTTP_POST, .handler = h_codes_update},
        {.uri = "/api/codes/delete", .method = HTTP_POST, .handler = h_codes_delete},
        {.uri = "/api/schedules", .method = HTTP_GET, .handler = h_sched_get},
        {.uri = "/api/schedules", .method = HTTP_POST, .handler = h_sched_set},
        {.uri = "/api/wifi/scan", .method = HTTP_GET, .handler = h_wifi_scan},
        {.uri = "/api/wifi", .method = HTTP_POST, .handler = h_wifi_set},
        {.uri = "/api/wifi/forget", .method = HTTP_POST, .handler = h_wifi_forget},
        {.uri = "/api/settings", .method = HTTP_POST, .handler = h_settings},
        {.uri = "/api/restart", .method = HTTP_POST, .handler = h_restart},
        {.uri = "/api/factory_reset", .method = HTTP_POST, .handler = h_factory_reset},
        {.uri = "/api/ota", .method = HTTP_POST, .handler = h_ota},
    };
    const size_t n_uris = sizeof(uris) / sizeof(uris[0]);

    httpd_config_t cfg = HTTPD_DEFAULT_CONFIG();
    cfg.server_port = 80;
    cfg.max_uri_handlers = n_uris + 4;
    cfg.stack_size = 12288;
    cfg.lru_purge_enable = true;
    cfg.max_open_sockets = 10;
    cfg.recv_wait_timeout = 15;
    cfg.send_wait_timeout = 15;
    httpd_handle_t srv = NULL;
    esp_err_t err = httpd_start(&srv, &cfg);
    if (err != ESP_OK) {
        return err;
    }
    for (size_t i = 0; i < n_uris; i++) {
        if (httpd_register_uri_handler(srv, &uris[i]) != ESP_OK) {
            ESP_LOGE(TAG, "cannot register %s", uris[i].uri);
        }
    }
    httpd_register_err_handler(srv, HTTPD_404_NOT_FOUND, h_404);
    ESP_LOGI(TAG, "Web UI on port 80 (%u handlers)", (unsigned)n_uris);
    return ESP_OK;
}
