#pragma once
#include "esp_err.h"
/* HTTP server on port 80: web UI, JSON API, OTA upload, captive portal redirect. */
esp_err_t web_start(void);
