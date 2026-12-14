#include "wifi_mgr.h"
#include <string.h>
#include <stdlib.h>
#include <stdio.h>
#include "freertos/FreeRTOS.h"
#include "freertos/event_groups.h"
#include "freertos/task.h"
#include "esp_wifi.h"
#include "esp_netif.h"
#include "esp_event.h"
#include "esp_timer.h"
#include "esp_mac.h"
#include "esp_log.h"

static const char *TAG = "wifi";

#define CONNECTED_BIT BIT0
#define FAILS_BEFORE_AP 5          /* failed attempts before the setup AP comes up */
#define RETRY_SLOW_US (15 * 1000000LL)
#define AP_IDLE_OFF_US (120 * 1000000LL)

static EventGroupHandle_t s_eg;
static esp_netif_t *s_sta;
static esp_timer_handle_t s_retry_timer, s_ap_off_timer;
static volatile bool s_ap_on, s_have_creds, s_scanning;
static int s_fail;
static char s_ap_ssid[33];

static void start_ap(void)
{
    if (s_ap_on) {
        return;
    }
    s_ap_on = true;
    esp_wifi_set_mode(WIFI_MODE_APSTA);
    ESP_LOGW(TAG, "Setup AP \"%s\" started (http://192.168.4.1)", s_ap_ssid);
}

static void stop_ap(void)
{
    if (!s_ap_on) {
        return;
    }
    s_ap_on = false;
    esp_wifi_set_mode(WIFI_MODE_STA);
    ESP_LOGI(TAG, "Setup AP stopped");
}

static void retry_cb(void *arg)
{
    if (s_have_creds && !s_scanning) {
        esp_wifi_connect();
    }
}

static void ap_off_cb(void *arg)
{
    if (!wifi_mgr_is_connected() || !s_ap_on) {
        return;
    }
    wifi_sta_list_t list;
    if (esp_wifi_ap_get_sta_list(&list) == ESP_OK && list.num > 0) {
        esp_timer_start_once(s_ap_off_timer, AP_IDLE_OFF_US); /* someone is still using it */
        return;
    }
    stop_ap();
}

static void on_event(void *arg, esp_event_base_t base, int32_t id, void *data)
{
    if (base == WIFI_EVENT && id == WIFI_EVENT_STA_START) {
        if (s_have_creds) {
            esp_wifi_connect();
        }
    } else if (base == WIFI_EVENT && id == WIFI_EVENT_STA_DISCONNECTED) {
        xEventGroupClearBits(s_eg, CONNECTED_BIT);
        if (!s_have_creds || s_scanning) {
            return;
        }
        s_fail++;
        ESP_LOGW(TAG, "Disconnected (attempt %d)", s_fail);
        if (s_fail >= FAILS_BEFORE_AP) {
            start_ap();
            esp_timer_stop(s_retry_timer);
            esp_timer_start_once(s_retry_timer, RETRY_SLOW_US);
        } else {
            esp_timer_stop(s_retry_timer);
            esp_timer_start_once(s_retry_timer, 1000000LL);
        }
    } else if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP) {
        ip_event_got_ip_t *e = (ip_event_got_ip_t *)data;
        ESP_LOGI(TAG, "Connected, IP " IPSTR, IP2STR(&e->ip_info.ip));
        s_fail = 0;
        xEventGroupSetBits(s_eg, CONNECTED_BIT);
        if (s_ap_on) {
            esp_timer_stop(s_ap_off_timer);
            esp_timer_start_once(s_ap_off_timer, AP_IDLE_OFF_US);
        }
    }
}

esp_err_t wifi_mgr_start(const char *hostname)
{
    s_eg = xEventGroupCreate();
    s_sta = esp_netif_create_default_wifi_sta();
    esp_netif_create_default_wifi_ap();
    esp_netif_set_hostname(s_sta, hostname);

    wifi_init_config_t cfg = WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&cfg));
    ESP_ERROR_CHECK(esp_event_handler_register(WIFI_EVENT, ESP_EVENT_ANY_ID, on_event, NULL));
    ESP_ERROR_CHECK(esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, on_event, NULL));

    const esp_timer_create_args_t rt = {.callback = retry_cb, .name = "wifi_retry"};
    const esp_timer_create_args_t at = {.callback = ap_off_cb, .name = "ap_off"};
    ESP_ERROR_CHECK(esp_timer_create(&rt, &s_retry_timer));
    ESP_ERROR_CHECK(esp_timer_create(&at, &s_ap_off_timer));

    uint8_t mac[6];
    esp_read_mac(mac, ESP_MAC_WIFI_SOFTAP);
    snprintf(s_ap_ssid, sizeof(s_ap_ssid), "%.24s-%02X%02X", hostname, mac[4], mac[5]);

    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_APSTA));
    wifi_config_t ap = {0};
    strlcpy((char *)ap.ap.ssid, s_ap_ssid, sizeof(ap.ap.ssid));
    ap.ap.ssid_len = strlen(s_ap_ssid);
    ap.ap.channel = 1;
    ap.ap.authmode = WIFI_AUTH_OPEN;
    ap.ap.max_connection = 4;
    ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_AP, &ap));

    wifi_config_t sta = {0};
    esp_wifi_get_config(WIFI_IF_STA, &sta);
    s_have_creds = sta.sta.ssid[0] != 0;
    if (s_have_creds) {
        ESP_LOGI(TAG, "Connecting to \"%s\"", (char *)sta.sta.ssid);
        s_ap_on = false;
        ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));
    } else {
        ESP_LOGW(TAG, "No Wi-Fi credentials stored: setup AP \"%s\"", s_ap_ssid);
        s_ap_on = true;
    }
    ESP_ERROR_CHECK(esp_wifi_set_ps(WIFI_PS_NONE)); /* snappy web UI, device is mains powered */
    return esp_wifi_start();
}

esp_err_t wifi_mgr_set_credentials(const char *ssid, const char *pass)
{
    wifi_config_t c = {0};
    strlcpy((char *)c.sta.ssid, ssid, sizeof(c.sta.ssid));
    strlcpy((char *)c.sta.password, pass ? pass : "", sizeof(c.sta.password));
    c.sta.threshold.authmode = WIFI_AUTH_OPEN;
    c.sta.scan_method = WIFI_ALL_CHANNEL_SCAN;
    c.sta.sort_method = WIFI_CONNECT_AP_BY_SIGNAL;

    s_have_creds = false; /* silence the disconnect handler while we switch */
    esp_timer_stop(s_retry_timer);
    esp_wifi_disconnect();
    vTaskDelay(pdMS_TO_TICKS(100));
    esp_err_t err = esp_wifi_set_config(WIFI_IF_STA, &c);
    if (err != ESP_OK) {
        return err;
    }
    s_fail = 0;
    s_have_creds = true;
    ESP_LOGI(TAG, "New credentials for \"%s\"", ssid);
    return esp_wifi_connect();
}

esp_err_t wifi_mgr_forget(void)
{
    s_have_creds = false;
    esp_timer_stop(s_retry_timer);
    esp_wifi_disconnect();
    wifi_config_t c = {0};
    esp_wifi_set_config(WIFI_IF_STA, &c);
    start_ap();
    return ESP_OK;
}

bool wifi_mgr_wait_connected(uint32_t timeout_ms)
{
    return xEventGroupWaitBits(s_eg, CONNECTED_BIT, pdFALSE, pdTRUE, pdMS_TO_TICKS(timeout_ms)) & CONNECTED_BIT;
}

bool wifi_mgr_is_connected(void)
{
    return s_eg && (xEventGroupGetBits(s_eg) & CONNECTED_BIT);
}

bool wifi_mgr_ap_active(void)
{
    return s_ap_on;
}

const char *wifi_mgr_ap_ssid(void)
{
    return s_ap_ssid;
}

void wifi_mgr_get_ip(char *buf, size_t len)
{
    esp_netif_ip_info_t ip = {0};
    if (wifi_mgr_is_connected() && esp_netif_get_ip_info(s_sta, &ip) == ESP_OK) {
        snprintf(buf, len, IPSTR, IP2STR(&ip.ip));
    } else {
        buf[0] = 0;
    }
}

void wifi_mgr_get_ssid(char *buf, size_t len)
{
    wifi_config_t c = {0};
    esp_wifi_get_config(WIFI_IF_STA, &c);
    strlcpy(buf, (char *)c.sta.ssid, len);
}

int wifi_mgr_rssi(void)
{
    wifi_ap_record_t ap;
    if (wifi_mgr_is_connected() && esp_wifi_sta_get_ap_info(&ap) == ESP_OK) {
        return ap.rssi;
    }
    return 0;
}

int wifi_mgr_scan(wifi_net_t *out, int max)
{
    s_scanning = true;
    esp_err_t err = esp_wifi_scan_start(NULL, true);
    if (err != ESP_OK && !wifi_mgr_is_connected()) {
        /* A pending connection attempt blocks scanning: pause it and retry. */
        esp_timer_stop(s_retry_timer);
        esp_wifi_disconnect();
        vTaskDelay(pdMS_TO_TICKS(200));
        err = esp_wifi_scan_start(NULL, true);
    }
    int count = 0;
    if (err == ESP_OK) {
        uint16_t n = 0;
        esp_wifi_scan_get_ap_num(&n);
        if (n > 20) {
            n = 20;
        }
        wifi_ap_record_t *recs = calloc(n ? n : 1, sizeof(*recs));
        if (recs && esp_wifi_scan_get_ap_records(&n, recs) == ESP_OK) {
            for (int i = 0; i < n && count < max; i++) {
                if (!recs[i].ssid[0]) {
                    continue;
                }
                bool dup = false;
                for (int j = 0; j < count; j++) {
                    dup |= strcmp(out[j].ssid, (char *)recs[i].ssid) == 0;
                }
                if (dup) {
                    continue;
                }
                strlcpy(out[count].ssid, (char *)recs[i].ssid, sizeof(out[count].ssid));
                out[count].rssi = recs[i].rssi;
                out[count].secure = recs[i].authmode != WIFI_AUTH_OPEN;
                count++;
            }
        } else {
            esp_wifi_clear_ap_list();
        }
        free(recs);
    } else {
        ESP_LOGW(TAG, "Scan failed: %s", esp_err_to_name(err));
    }
    s_scanning = false;
    if (s_have_creds && !wifi_mgr_is_connected()) {
        esp_wifi_connect();
    }
    return count;
}
