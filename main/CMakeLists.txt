# The web UI is a Preact + Vite project in web/, built into a single gzipped file.
set(web_gz "${CMAKE_CURRENT_LIST_DIR}/web/index.html.gz")
if(NOT EXISTS "${web_gz}")
    message(FATAL_ERROR "Web UI not built: cd web && npm install && npm run build "
                        "(expected ${web_gz}; tools/build.sh does everything)")
endif()

idf_component_register(
    SRCS "main.c" "app_config.c" "wifi_mgr.c" "captive_dns.c" "improv.c"
         "ir.c" "irlib.cpp" "ac.c" "codes.c" "schedule.c" "web.c"
    INCLUDE_DIRS "."
    EMBED_FILES "web/index.html.gz"
    EMBED_TXTFILES "web/presets.json"
    PRIV_REQUIRES irremoteesp8266 esp_driver_rmt esp_driver_gpio esp_driver_uart esp_wifi esp_netif
                  esp_event nvs_flash esp_http_server app_update esp_timer json
                  mbedtls lwip esp_app_format esp_partition
)

# irlib.cpp includes the IRremoteESP8266 headers (third-party, compiled with -Wall here):
# silence their warnings so -Werror=all cannot fail the build.
set_source_files_properties(irlib.cpp PROPERTIES COMPILE_OPTIONS "-w")
