/*
 * ESP32-S3 standalone Wi-Fi IR remote: any AC (IRremoteESP8266 IRac) and any TV / IR device.
 */
#include <string.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_err.h"
#include "esp_log.h"
#include "esp_event.h"
#include "esp_netif.h"
#include "esp_ota_ops.h"
#include "esp_heap_caps.h"
#include "esp_app_desc.h"
#include "nvs_flash.h"
#include "mdns.h"
#include "sdkconfig.h"

#include "app_config.h"
#include "ir.h"
#include "irlib.h"
#include "ac.h"
#include "codes.h"
#include "schedule.h"
#include "wifi_mgr.h"
#include "captive_dns.h"
#include "improv.h"
#include "web.h"

static const char *TAG = "main";

static void nvs_init(void)
{
    esp_err_t err = nvs_flash_init();
    if (err == ESP_ERR_NVS_NO_FREE_PAGES || err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_LOGW(TAG, "NVS partition needs erasing (%s)", esp_err_to_name(err));
        ESP_ERROR_CHECK(nvs_flash_erase());
        err = nvs_flash_init();
    }
    ESP_ERROR_CHECK(err);
}

static void mdns_setup(const char *host, const char *friendly)
{
    esp_err_t err = mdns_init();
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "mDNS init failed: %s", esp_err_to_name(err));
        return;
    }
    mdns_hostname_set(host);
    mdns_instance_name_set(friendly);
    mdns_service_add(NULL, "_http", "_tcp", 80, NULL, 0);
    ESP_LOGI(TAG, "mDNS: http://%s.local/", host);
}

void app_main(void)
{
    const esp_app_desc_t *app = esp_app_get_description();
    ESP_LOGI(TAG, "IR Remote %s (ESP-IDF %s)", app->version, app->idf_ver);

    nvs_init();
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    app_config_load();

    esp_err_t err = codes_init();
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "Code library unavailable: %s", esp_err_to_name(err));
    }
    ESP_ERROR_CHECK(ir_init(CONFIG_IR_TX_GPIO, CONFIG_IR_RX_GPIO, CONFIG_IR_CARRIER_HZ));
    ESP_ERROR_CHECK(irlib_init());
    ac_init();
    if (ir_has_receiver()) {
        ir_set_rx_callback(codes_on_rx);
    }

    const app_config_t *cfg = app_config();
    ESP_ERROR_CHECK(wifi_mgr_start(cfg->name));
    captive_dns_start();
    improv_start();
    mdns_setup(cfg->name, cfg->friendly);
    schedule_start();
    ESP_ERROR_CHECK(web_start());

    /* Everything came up: keep this firmware (cancels the OTA rollback). */
    err = esp_ota_mark_app_valid_cancel_rollback();
    if (err != ESP_OK && err != ESP_ERR_NOT_SUPPORTED) {
        ESP_LOGW(TAG, "mark valid: %s", esp_err_to_name(err));
    }
    ESP_LOGI(TAG, "Ready. Free heap: internal %u KB, PSRAM %u KB",
             (unsigned)(heap_caps_get_free_size(MALLOC_CAP_INTERNAL) / 1024),
             (unsigned)(heap_caps_get_free_size(MALLOC_CAP_SPIRAM) / 1024));
}
