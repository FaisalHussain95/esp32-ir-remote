#include "app_config.h"
#include <string.h>
#include <stdlib.h>
#include <time.h>
#include "nvs.h"
#include "sdkconfig.h"

static app_config_t s_cfg;

static void load_str(nvs_handle_t h, const char *key, char *dst, size_t len, const char *def)
{
    size_t l = len;
    if (nvs_get_str(h, key, dst, &l) != ESP_OK) {
        strlcpy(dst, def, len);
    }
}

esp_err_t app_config_load(void)
{
    nvs_handle_t h;
    esp_err_t err = nvs_open("cfg", NVS_READONLY, &h);
    if (err == ESP_OK) {
        load_str(h, "name", s_cfg.name, sizeof(s_cfg.name), CONFIG_IR_DEFAULT_NAME);
        load_str(h, "friendly", s_cfg.friendly, sizeof(s_cfg.friendly), CONFIG_IR_FRIENDLY_NAME);
        load_str(h, "auser", s_cfg.auth_user, sizeof(s_cfg.auth_user), "admin");
        load_str(h, "apass", s_cfg.auth_pass, sizeof(s_cfg.auth_pass), "");
        load_str(h, "tz", s_cfg.tz, sizeof(s_cfg.tz), "UTC0");
        nvs_close(h);
    } else {
        strlcpy(s_cfg.name, CONFIG_IR_DEFAULT_NAME, sizeof(s_cfg.name));
        strlcpy(s_cfg.friendly, CONFIG_IR_FRIENDLY_NAME, sizeof(s_cfg.friendly));
        strlcpy(s_cfg.auth_user, "admin", sizeof(s_cfg.auth_user));
        s_cfg.auth_pass[0] = 0;
        strlcpy(s_cfg.tz, "UTC0", sizeof(s_cfg.tz));
    }
    setenv("TZ", s_cfg.tz, 1);
    tzset();
    return ESP_OK;
}

esp_err_t app_config_save(void)
{
    nvs_handle_t h;
    esp_err_t err = nvs_open("cfg", NVS_READWRITE, &h);
    if (err != ESP_OK) {
        return err;
    }
    nvs_set_str(h, "name", s_cfg.name);
    nvs_set_str(h, "friendly", s_cfg.friendly);
    nvs_set_str(h, "auser", s_cfg.auth_user);
    nvs_set_str(h, "apass", s_cfg.auth_pass);
    nvs_set_str(h, "tz", s_cfg.tz);
    err = nvs_commit(h);
    nvs_close(h);
    setenv("TZ", s_cfg.tz, 1);
    tzset();
    return err;
}

app_config_t *app_config(void)
{
    return &s_cfg;
}
