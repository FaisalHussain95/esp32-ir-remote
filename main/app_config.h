#pragma once
#include "esp_err.h"

/* Runtime settings stored in NVS (namespace "cfg"), editable from the web UI. */
typedef struct {
    char name[32];        /* host name (mDNS, DHCP, AP SSID prefix) */
    char friendly[48];    /* title shown in the web UI */
    char auth_user[32];   /* basic auth user; auth disabled when auth_pass is empty */
    char auth_pass[64];
    char tz[64];          /* POSIX TZ string, e.g. "CET-1CEST,M3.5.0,M10.5.0/3" */
} app_config_t;

esp_err_t app_config_load(void);
esp_err_t app_config_save(void);
app_config_t *app_config(void);
