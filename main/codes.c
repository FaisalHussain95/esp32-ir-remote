#include "codes.h"
#include <string.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/stat.h>
#include <dirent.h>
#include <unistd.h>
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "esp_log.h"
#include "esp_heap_caps.h"
#include "esp_littlefs.h"
#include "irlib.h"

static const char *TAG = "codes";
#define FS_BASE "/data"
#define CODES_DIR FS_BASE "/codes"
#define FILE_MAGIC 0x32435249u   /* "IRC2" little endian */

/* On-flash header (v2), followed by n uint16 durations for RAW codes. */
typedef struct __attribute__((packed)) {
    uint32_t magic;
    char name[32];
    char device[24];
    uint8_t kind;
    uint8_t repeat;
    int16_t protocol;
    uint16_t bits;
    uint64_t value;
    uint16_t khz;
    uint16_t n;
} blob_hdr_t;

/* Header written by the first firmware (no magic). Converted on boot. */
typedef struct __attribute__((packed)) {
    char name[32];
    char device[24];
    uint8_t type;     /* 0 raw, 1 NEC (a=address, b=command), 2 Samsung (a=data), 3 TCL112 */
    uint8_t repeat;   /* times sent, 1..5 */
    uint32_t a, b;
    uint16_t n;
} blob_hdr_v1_t;

static code_info_t *s_idx;   /* CODES_MAX entries, in PSRAM */
static bool *s_used;
static int s_count;
static SemaphoreHandle_t s_lock;
static volatile bool s_learn;
static capture_t *s_cap;
static bool s_have_cap;

const char *code_kind_name(uint8_t kind)
{
    return kind == CODE_PROTO ? "proto" : "raw";
}

static void path_for(int id, char *p, size_t len)
{
    snprintf(p, len, CODES_DIR "/%04d.bin", id);
}

static void *big_calloc(size_t n, size_t sz)
{
    void *p = heap_caps_calloc(n, sz, MALLOC_CAP_SPIRAM);
    return p ? p : calloc(n, sz);
}

static void hdr_to_info(const blob_hdr_t *hd, int id, code_info_t *c)
{
    memset(c, 0, sizeof(*c));
    c->id = id;
    memcpy(c->name, hd->name, sizeof(c->name));
    c->name[sizeof(c->name) - 1] = 0;
    memcpy(c->device, hd->device, sizeof(c->device));
    c->device[sizeof(c->device) - 1] = 0;
    c->kind = hd->kind;
    c->repeat = hd->repeat;
    c->protocol = hd->protocol;
    c->bits = hd->bits;
    c->value = hd->value;
    c->khz = hd->khz;
    c->n = hd->n;
}

static esp_err_t write_file(int id, const code_info_t *info, const uint16_t *raw)
{
    blob_hdr_t hd;
    memset(&hd, 0, sizeof(hd));
    size_t rn = (info->kind == CODE_RAW) ? info->n : 0;
    hd.magic = FILE_MAGIC;
    strlcpy(hd.name, info->name, sizeof(hd.name));
    strlcpy(hd.device, info->device, sizeof(hd.device));
    hd.kind = info->kind;
    hd.repeat = info->repeat;
    hd.protocol = info->protocol;
    hd.bits = info->bits;
    hd.value = info->value;
    hd.khz = info->khz;
    hd.n = (uint16_t)rn;
    char p[48], tmp[52];
    path_for(id, p, sizeof(p));
    snprintf(tmp, sizeof(tmp), "%s.tmp", p);
    FILE *f = fopen(tmp, "wb");
    if (!f) {
        return ESP_FAIL;
    }
    bool ok = fwrite(&hd, sizeof(hd), 1, f) == 1;
    if (ok && rn) {
        ok = fwrite(raw, sizeof(uint16_t), rn, f) == rn;
    }
    ok = (fclose(f) == 0) && ok;
    if (!ok) {
        unlink(tmp);
        return ESP_ERR_NO_MEM; /* most likely: filesystem full */
    }
    unlink(p);
    return rename(tmp, p) == 0 ? ESP_OK : ESP_FAIL;
}

/* Convert a v1 file in place. Returns true if the code is usable afterwards. */
static bool migrate_v1(int id, FILE *f, code_info_t *c)
{
    blob_hdr_v1_t old;
    rewind(f);
    if (fread(&old, sizeof(old), 1, f) != 1) {
        return false;
    }
    memset(c, 0, sizeof(*c));
    c->id = id;
    memcpy(c->name, old.name, sizeof(c->name));
    c->name[sizeof(c->name) - 1] = 0;
    memcpy(c->device, old.device, sizeof(c->device));
    c->device[sizeof(c->device) - 1] = 0;
    c->repeat = old.repeat > 1 ? (uint8_t)(old.repeat - 1) : 0;
    if (c->repeat > 5) {
        c->repeat = 5;
    }
    uint16_t *raw = NULL;
    bool ok = true;
    if (old.type == 0) {
        c->kind = CODE_RAW;
        c->khz = 38;
        c->n = old.n;
        if (old.n < 4 || old.n > CODES_RAW_MAX || !(raw = big_calloc(old.n, sizeof(uint16_t))) ||
            fread(raw, sizeof(uint16_t), old.n, f) != old.n) {
            ok = false;
        }
    } else if (old.type == 1) {
        int proto = 0;
        uint64_t value = 0;
        uint16_t bits = 0, rep = 0;
        esp_err_t err;
        if (old.a <= 0xFF) {
            err = irlib_from_flipper("NEC", old.a, old.b, &proto, &value, &bits, &rep);
        } else {
            uint32_t cmd = (old.b & 0xFF) | ((~old.b & 0xFF) << 8);
            err = irlib_from_flipper("NECext", old.a, cmd, &proto, &value, &bits, &rep);
        }
        ok = err == ESP_OK;
        c->kind = CODE_PROTO;
        c->protocol = (int16_t)proto;
        c->value = value;
        c->bits = bits;
    } else if (old.type == 2) {
        c->kind = CODE_PROTO;
        c->protocol = (int16_t)irlib_protocol_from_name("SAMSUNG");
        c->value = old.a;
        c->bits = 32;
        ok = c->protocol > 0;
    } else {
        ok = false; /* TCL112 frames: use the AC page instead */
    }
    if (ok) {
        ok = write_file(id, c, raw) == ESP_OK;
    }
    free(raw);
    ESP_LOGI(TAG, "Migrated code %d \"%s\": %s", id, c->name, ok ? "ok" : "dropped");
    return ok;
}

esp_err_t codes_init(void)
{
    s_lock = xSemaphoreCreateMutex();
    s_cap = big_calloc(1, sizeof(capture_t));
    s_idx = big_calloc(CODES_MAX, sizeof(code_info_t));
    s_used = big_calloc(CODES_MAX, sizeof(bool));
    if (!s_lock || !s_cap || !s_idx || !s_used) {
        return ESP_ERR_NO_MEM;
    }
    esp_vfs_littlefs_conf_t conf = {
        .base_path = FS_BASE,
        .partition_label = "storage",
        .format_if_mount_failed = true,
        .dont_mount = false,
    };
    esp_err_t err = esp_vfs_littlefs_register(&conf);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "LittleFS mount failed: %s", esp_err_to_name(err));
        return err;
    }
    mkdir(CODES_DIR, 0775);

    DIR *dir = opendir(CODES_DIR);
    struct dirent *de;
    while (dir && (de = readdir(dir)) != NULL) {
        int id;
        char p[48];
        size_t len = strlen(de->d_name);
        if (len > 4 && strcmp(de->d_name + len - 4, ".tmp") == 0) {
            snprintf(p, sizeof(p), CODES_DIR "/%.32s", de->d_name);
            unlink(p); /* interrupted write */
            continue;
        }
        if (sscanf(de->d_name, "%d.bin", &id) != 1 || id < 0 || id >= CODES_MAX) {
            continue;
        }
        path_for(id, p, sizeof(p));
        FILE *f = fopen(p, "rb");
        if (!f) {
            continue;
        }
        blob_hdr_t hd;
        bool ok = false;
        code_info_t c;
        memset(&c, 0, sizeof(c));
        if (fread(&hd, sizeof(hd), 1, f) == 1 && hd.magic == FILE_MAGIC) {
            hdr_to_info(&hd, id, &c);
            ok = c.kind == CODE_PROTO || (c.kind == CODE_RAW && c.n >= 4 && c.n <= CODES_RAW_MAX);
        } else {
            ok = migrate_v1(id, f, &c);
        }
        fclose(f);
        if (ok) {
            s_idx[id] = c;
            s_used[id] = true;
            s_count++;
        }
    }
    if (dir) {
        closedir(dir);
    }
    size_t total = 0, used = 0;
    codes_storage_info(&total, &used);
    ESP_LOGI(TAG, "%d IR codes loaded, storage %u/%u KB used", s_count, (unsigned)(used / 1024),
             (unsigned)(total / 1024));
    return ESP_OK;
}

void codes_storage_info(size_t *total, size_t *used)
{
    *total = *used = 0;
    esp_littlefs_info("storage", total, used);
}

int codes_count(void)
{
    return s_count;
}

int codes_list(code_info_t *out, int max)
{
    int n = 0;
    xSemaphoreTake(s_lock, portMAX_DELAY);
    for (int id = 0; id < CODES_MAX && n < max; id++) {
        if (s_used[id]) {
            out[n++] = s_idx[id];
        }
    }
    xSemaphoreGive(s_lock);
    return n;
}

static bool valid(const code_info_t *c, const uint16_t *raw)
{
    if (c->kind == CODE_RAW) {
        return raw && c->n >= 4 && c->n <= CODES_RAW_MAX;
    }
    if (c->kind == CODE_PROTO) {
        const irlib_proto_t *list;
        int n = irlib_protocols(&list);
        for (int i = 0; i < n; i++) {
            if (list[i].id == c->protocol) {
                return !list[i].state && c->bits <= 64;
            }
        }
    }
    return false;
}

int codes_add(const code_info_t *info, const uint16_t *raw)
{
    if (!info || !valid(info, raw)) {
        return -1;
    }
    xSemaphoreTake(s_lock, portMAX_DELAY);
    int id = -1;
    for (int i = 0; i < CODES_MAX; i++) {
        if (!s_used[i]) {
            id = i;
            break;
        }
    }
    if (id >= 0) {
        code_info_t c = *info;
        c.id = id;
        if (c.repeat > 5) {
            c.repeat = 5;
        }
        if (c.kind == CODE_PROTO) {
            c.n = 0;
            c.khz = 0;
        } else {
            c.protocol = 0;
            c.bits = 0;
            c.value = 0;
        }
        if (write_file(id, &c, raw) == ESP_OK) {
            s_idx[id] = c;
            s_used[id] = true;
            s_count++;
        } else {
            id = -1;
        }
    }
    xSemaphoreGive(s_lock);
    return id;
}

esp_err_t codes_get_raw(int id, uint16_t *raw, size_t *n)
{
    if (id < 0 || id >= CODES_MAX || !s_used[id]) {
        return ESP_ERR_NOT_FOUND;
    }
    char p[48];
    path_for(id, p, sizeof(p));
    FILE *f = fopen(p, "rb");
    if (!f) {
        return ESP_ERR_NOT_FOUND;
    }
    blob_hdr_t hd;
    esp_err_t err = ESP_FAIL;
    if (fread(&hd, sizeof(hd), 1, f) == 1 && hd.magic == FILE_MAGIC) {
        size_t cnt = hd.n < *n ? hd.n : *n;
        *n = fread(raw, sizeof(uint16_t), cnt, f);
        err = ESP_OK;
    }
    fclose(f);
    return err;
}

esp_err_t codes_update_meta(int id, const char *name, const char *device, int repeat)
{
    if (id < 0 || id >= CODES_MAX || !s_used[id]) {
        return ESP_ERR_NOT_FOUND;
    }
    code_info_t c = s_idx[id];
    if (name) strlcpy(c.name, name, sizeof(c.name));
    if (device) strlcpy(c.device, device, sizeof(c.device));
    if (repeat >= 0 && repeat <= 5) c.repeat = (uint8_t)repeat;
    uint16_t *raw = NULL;
    if (c.kind == CODE_RAW) {
        size_t n = CODES_RAW_MAX;
        raw = big_calloc(CODES_RAW_MAX, sizeof(uint16_t));
        if (!raw || codes_get_raw(id, raw, &n) != ESP_OK) {
            free(raw);
            return ESP_FAIL;
        }
        c.n = (uint16_t)n;
    }
    xSemaphoreTake(s_lock, portMAX_DELAY);
    esp_err_t err = write_file(id, &c, raw);
    if (err == ESP_OK) {
        s_idx[id] = c;
    }
    xSemaphoreGive(s_lock);
    free(raw);
    return err;
}

esp_err_t codes_delete(int id)
{
    if (id < 0 || id >= CODES_MAX || !s_used[id]) {
        return ESP_ERR_NOT_FOUND;
    }
    char p[48];
    path_for(id, p, sizeof(p));
    xSemaphoreTake(s_lock, portMAX_DELAY);
    unlink(p);
    s_used[id] = false;
    s_count--;
    xSemaphoreGive(s_lock);
    return ESP_OK;
}

esp_err_t codes_send_info(const code_info_t *c, const uint16_t *raw)
{
    if (!c) {
        return ESP_ERR_INVALID_ARG;
    }
    uint8_t rep = c->repeat > 5 ? 5 : c->repeat;
    if (c->kind == CODE_PROTO) {
        return irlib_send_value(c->protocol, c->value, c->bits, rep);
    }
    if (!raw || c->n == 0 || c->n > CODES_RAW_MAX) {
        return ESP_ERR_INVALID_ARG;
    }
    return irlib_send_raw(raw, c->n, c->khz, (uint8_t)(rep + 1));
}

esp_err_t codes_send(int id)
{
    if (id < 0 || id >= CODES_MAX || !s_used[id]) {
        return ESP_ERR_NOT_FOUND;
    }
    xSemaphoreTake(s_lock, portMAX_DELAY);
    code_info_t c = s_idx[id];
    xSemaphoreGive(s_lock);
    esp_err_t err;
    if (c.kind == CODE_PROTO) {
        err = codes_send_info(&c, NULL);
    } else {
        uint16_t *raw = big_calloc(CODES_RAW_MAX, sizeof(uint16_t));
        size_t n = CODES_RAW_MAX;
        err = raw ? codes_get_raw(id, raw, &n) : ESP_ERR_NO_MEM;
        if (err == ESP_OK) {
            c.n = (uint16_t)n;
            err = codes_send_info(&c, raw);
        }
        free(raw);
    }
    ESP_LOGI(TAG, "Sent \"%s / %s\": %s", c.device, c.name, esp_err_to_name(err));
    return err;
}

void codes_set_learn(bool on)
{
    s_learn = on;
    ESP_LOGI(TAG, "Learn mode %s", on ? "ON" : "off");
}

bool codes_learn_enabled(void)
{
    return s_learn;
}

void codes_on_rx(const uint32_t *d, size_t n)
{
    if (!s_learn || !s_cap) {
        return;
    }
    ESP_LOGI(TAG, "RX %u durations", (unsigned)n);
    if (n > CODES_RAW_MAX) {
        n = CODES_RAW_MAX;
    }
    xSemaphoreTake(s_lock, portMAX_DELAY);
    s_cap->seq++;
    s_cap->n = (uint16_t)n;
    for (size_t i = 0; i < n; i++) {
        s_cap->raw[i] = d[i] > 65535 ? 65535 : (uint16_t)d[i];
    }
    s_have_cap = true;
    xSemaphoreGive(s_lock);
}

bool codes_last_capture(capture_t *out)
{
    if (!s_have_cap) {
        return false;
    }
    xSemaphoreTake(s_lock, portMAX_DELAY);
    *out = *s_cap;
    xSemaphoreGive(s_lock);
    return true;
}
