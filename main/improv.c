#include "improv.h"
#include <string.h>
#include <stdio.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "driver/uart.h"
#include "esp_app_desc.h"
#include "esp_log.h"
#include "wifi_mgr.h"
#include "app_config.h"

static const char *TAG = "improv";

#define IMPROV_UART UART_NUM_0
#define IMPROV_VERSION 1

enum { T_CURRENT_STATE = 1, T_ERROR_STATE = 2, T_RPC = 3, T_RPC_RESULT = 4 };
enum { S_AUTHORIZED = 2, S_PROVISIONING = 3, S_PROVISIONED = 4 };
enum { E_NONE = 0, E_INVALID_RPC = 1, E_UNKNOWN_RPC = 2, E_UNABLE_TO_CONNECT = 3, E_UNKNOWN = 0xFF };
enum { C_WIFI_SETTINGS = 1, C_GET_STATE = 2, C_GET_INFO = 3, C_SCAN = 4 };

static void send_packet(uint8_t type, const uint8_t *data, uint8_t len)
{
    uint8_t pkt[6 + 3 + 255 + 2];
    memcpy(pkt, "IMPROV", 6);
    pkt[6] = IMPROV_VERSION;
    pkt[7] = type;
    pkt[8] = len;
    memcpy(&pkt[9], data, len);
    uint8_t sum = 0;
    for (int i = 0; i < 9 + len; i++) {
        sum += pkt[i];
    }
    pkt[9 + len] = sum;
    pkt[10 + len] = '\n';
    uart_write_bytes(IMPROV_UART, pkt, 11 + len);
}

static void send_state(uint8_t s)
{
    send_packet(T_CURRENT_STATE, &s, 1);
}

static void send_error(uint8_t e)
{
    send_packet(T_ERROR_STATE, &e, 1);
}

/* RPC result: [command, total_len, (len, string)*] */
static void send_result(uint8_t cmd, const char *const *strs, int n)
{
    uint8_t d[250];
    int p = 2;
    for (int i = 0; i < n; i++) {
        size_t l = strlen(strs[i]);
        if (p + 1 + l > sizeof(d)) {
            break;
        }
        d[p++] = (uint8_t)l;
        memcpy(&d[p], strs[i], l);
        p += l;
    }
    d[0] = cmd;
    d[1] = p - 2;
    send_packet(T_RPC_RESULT, d, p);
}

static void send_url(uint8_t cmd)
{
    char ip[20], url[40];
    wifi_mgr_get_ip(ip, sizeof(ip));
    snprintf(url, sizeof(url), "http://%s/", ip);
    const char *s[] = {url};
    send_result(cmd, s, 1);
}

static void handle_rpc(const uint8_t *d, uint8_t len)
{
    if (len < 2 || d[1] + 2 > len) {
        send_error(E_INVALID_RPC);
        return;
    }
    uint8_t cmd = d[0];
    const uint8_t *p = &d[2];
    uint8_t plen = d[1];

    switch (cmd) {
    case C_WIFI_SETTINGS: {
        if (plen < 2 || p[0] + 2 > plen || p[0] + 1 + p[p[0] + 1] + 1 > plen || p[0] > 32 || p[p[0] + 1] > 64) {
            send_error(E_INVALID_RPC);
            return;
        }
        char ssid[33] = {0}, pass[65] = {0};
        memcpy(ssid, &p[1], p[0]);
        memcpy(pass, &p[p[0] + 2], p[p[0] + 1]);
        send_error(E_NONE);
        send_state(S_PROVISIONING);
        wifi_mgr_set_credentials(ssid, pass);
        if (wifi_mgr_wait_connected(30000)) {
            send_state(S_PROVISIONED);
            send_url(C_WIFI_SETTINGS);
        } else {
            send_error(E_UNABLE_TO_CONNECT);
            send_state(S_AUTHORIZED);
        }
        break;
    }
    case C_GET_STATE:
        if (wifi_mgr_is_connected()) {
            send_state(S_PROVISIONED);
            send_url(C_GET_STATE);
        } else {
            send_state(S_AUTHORIZED);
        }
        break;
    case C_GET_INFO: {
        const esp_app_desc_t *app = esp_app_get_description();
        const char *s[] = {"IR Remote", app->version, "ESP32-S3", app_config()->friendly};
        send_result(C_GET_INFO, s, 4);
        break;
    }
    case C_SCAN: {
        static wifi_net_t nets[16];
        int n = wifi_mgr_scan(nets, 16);
        for (int i = 0; i < n; i++) {
            char rssi[8];
            snprintf(rssi, sizeof(rssi), "%d", nets[i].rssi);
            const char *s[] = {nets[i].ssid, rssi, nets[i].secure ? "YES" : "NO"};
            send_result(C_SCAN, s, 3);
        }
        send_result(C_SCAN, NULL, 0); /* end of list */
        break;
    }
    default:
        send_error(E_UNKNOWN_RPC);
    }
}

static void improv_task(void *arg)
{
    uint8_t buf[6 + 3 + 255 + 1];
    int pos = 0;
    for (;;) {
        uint8_t c;
        if (uart_read_bytes(IMPROV_UART, &c, 1, portMAX_DELAY) != 1) {
            continue;
        }
        if (pos < 6) {
            pos = (c == "IMPROV"[pos]) ? pos + 1 : (c == 'I' ? 1 : 0);
            if (pos > 0) {
                buf[pos - 1] = c;
            }
            continue;
        }
        buf[pos++] = c;
        if (pos >= 9 && pos == 9 + buf[8] + 1) {
            uint8_t sum = 0;
            for (int i = 0; i < pos - 1; i++) {
                sum += buf[i];
            }
            if (sum == buf[pos - 1] && buf[6] == IMPROV_VERSION && buf[7] == T_RPC) {
                handle_rpc(&buf[9], buf[8]);
            } else if (sum != buf[pos - 1]) {
                ESP_LOGW(TAG, "Bad checksum");
            }
            pos = 0;
        } else if (pos >= (int)sizeof(buf)) {
            pos = 0;
        }
    }
}

void improv_start(void)
{
    if (!uart_is_driver_installed(IMPROV_UART)) {
        ESP_ERROR_CHECK(uart_driver_install(IMPROV_UART, 512, 0, 0, NULL, 0));
    }
    xTaskCreate(improv_task, "improv", 4096, NULL, 3, NULL);
}
