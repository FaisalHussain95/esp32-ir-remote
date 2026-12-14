#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include "esp_err.h"

/*
 * Wi-Fi manager.
 * - Credentials live in the Wi-Fi driver's own NVS storage (never in the binary).
 * - No credentials, or the router unreachable for a while: a setup access point
 *   "<name>-XXXX" is started (open, 192.168.4.1) with a captive portal.
 * - Once the station connects, the AP shuts itself down when nobody uses it.
 */
typedef struct {
    char ssid[33];
    int8_t rssi;
    bool secure;
} wifi_net_t;

esp_err_t wifi_mgr_start(const char *hostname);
esp_err_t wifi_mgr_set_credentials(const char *ssid, const char *pass);
esp_err_t wifi_mgr_forget(void);
bool wifi_mgr_wait_connected(uint32_t timeout_ms);
bool wifi_mgr_is_connected(void);
bool wifi_mgr_ap_active(void);
const char *wifi_mgr_ap_ssid(void);
void wifi_mgr_get_ip(char *buf, size_t len);
void wifi_mgr_get_ssid(char *buf, size_t len);
int wifi_mgr_rssi(void);
int wifi_mgr_scan(wifi_net_t *out, int max);
