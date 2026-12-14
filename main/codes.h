#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include "esp_err.h"

#ifdef __cplusplus
extern "C" {
#endif

/*
 * "Universal remote" code library, persisted as files on the LittleFS "storage" partition (/data/codes),
 * with an index in PSRAM. Each code belongs to a device (e.g. "Living room TV") and is either
 * raw timings or a protocol value (any IRremoteESP8266 protocol: NEC, SAMSUNG, SONY, RC5, ...)
 * encoded on send by irlib.
 */
#define CODES_MAX 1000      /* N16R8: ~9.9 MB LittleFS + PSRAM index */
#define CODES_RAW_MAX 1024  /* max durations of a raw code / learned capture */

typedef enum { CODE_RAW = 0, CODE_PROTO = 1 } code_kind_t;

typedef struct {
    int id; char name[32]; char device[24];
    uint8_t kind;        // code_kind_t
    uint8_t repeat;      // PROTO: library repeat (extra frames, 0..5). RAW: extra sends (0..5)
    int16_t protocol;    // PROTO
    uint16_t bits;       // PROTO (0 = protocol default)
    uint64_t value;      // PROTO
    uint16_t khz;        // RAW carrier, 0 → 38
    uint16_t n;          // RAW durations
} code_info_t;

esp_err_t codes_init(void);
/* Filesystem usage in bytes. */
void codes_storage_info(size_t *total, size_t *used);
int codes_count(void);
int codes_list(code_info_t *out, int max);
/* raw: RAW codes only (info->n durations, 4..CODES_RAW_MAX), NULL for PROTO. Returns the new id or -1. */
int codes_add(const code_info_t *info, const uint16_t *raw);
/* name/device NULL = keep; repeat outside 0..5 = keep. */
esp_err_t codes_update_meta(int id, const char *name, const char *device, int repeat);
esp_err_t codes_delete(int id);
esp_err_t codes_send(int id);
/* Copies raw durations; *n in: capacity, out: count. */
esp_err_t codes_get_raw(int id, uint16_t *raw, size_t *n);
/* Send a code that is not (necessarily) stored. raw used for RAW only. */
esp_err_t codes_send_info(const code_info_t *info, const uint16_t *raw);

/* ---- Learn mode: last received frame from any remote (raw only, needs a receiver) ---- */
typedef struct {
    uint32_t seq;      /* increments on every capture */
    uint16_t n;
    uint16_t raw[CODES_RAW_MAX];
} capture_t;

void codes_set_learn(bool on);
bool codes_learn_enabled(void);
/* IR receive callback (signature of ir_rx_cb_t). */
void codes_on_rx(const uint32_t *d, size_t n);
/* Copy of the last capture (returns false if nothing captured yet). */
bool codes_last_capture(capture_t *out);
/* "raw" or "proto". */
const char *code_kind_name(uint8_t kind);

#ifdef __cplusplus
}
#endif
