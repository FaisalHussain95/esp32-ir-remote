#pragma once
/*
 * C API over IRremoteESP8266 (compiled in UNIT_TEST mode, see components/irremoteesp8266).
 * Every IR transmission goes through one worker task (16 KB stack, internal RAM):
 * the library encodes into a capture buffer which is then played on the RMT (ir.h).
 * All functions are thread safe; the send functions block until the IR has been sent.
 */
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include "esp_err.h"

#ifdef __cplusplus
extern "C" {
#endif

#define IRLIB_AC_UNITS 8     /* == AC_MAX: one IRac instance (toggle history) per unit */
#define IRLIB_CAPTURE_MAX 4096

typedef struct {
    bool power;
    int8_t mode;     // 0 auto, 1 cool, 2 heat, 3 dry, 4 fan            (stdAc::opmode_t)
    float temp;      // degrees
    bool celsius;
    int8_t fan;      // 0 auto, 1 min, 2 low, 3 medium, 4 high, 5 max, 6 medium-high (stdAc::fanspeed_t)
    int8_t swingv;   // -1 off, 0 auto, 1 highest, 2 high, 3 middle, 4 low, 5 lowest, 6 upper-middle
    int8_t swingh;   // -1 off, 0 auto, 1 left-max, 2 left, 3 middle, 4 right, 5 right-max, 6 wide
    bool quiet, turbo, econo, light, filter, clean, beep;
    int16_t sleep;   // -1 off, else minutes
} irlib_ac_state_t;

typedef struct {
    int16_t id;          // decode_type_t value
    char name[28];       // typeToString(), e.g. "TCL112AC", "NEC", "SAMSUNG"
    bool ac;             // IRac::isProtocolSupported()
    bool state;          // hasACState(): byte-array protocol (not sendable as a value)
    uint16_t bits;       // IRsend::defaultBits()
} irlib_proto_t;

esp_err_t irlib_init(void);                                     // after ir_init()
int  irlib_protocols(const irlib_proto_t **list);               // cached at init, sorted by name
int  irlib_protocol_from_name(const char *name);                // -1 if unknown (case-insensitive; numeric id accepted)
const char *irlib_protocol_name(int protocol);                  // "UNKNOWN" if unknown
int  irlib_ac_models(int protocol, int16_t *ids, const char **names, int max); // named models (may be 0)
int16_t irlib_model_from_name(const char *name);                // IRac::strToModel, -1 default; numeric accepted
const char *irlib_model_name(int protocol, int16_t model);      // NULL if not a named model
void irlib_ac_default_state(irlib_ac_state_t *st);              // on, cool, 24 C, auto fan, swing off
/* unit 0..IRLIB_AC_UNITS-1 keeps toggle history; unit -1 = one-off (brand finder, no history). */
esp_err_t irlib_send_ac(int unit, int protocol, int16_t model, const irlib_ac_state_t *st);
/* Tell a unit's IRac which state the AC is believed to be in (no IR sent), e.g. after boot. */
esp_err_t irlib_ac_set_prev(int unit, int protocol, int16_t model, const irlib_ac_state_t *st);
/* bits 0 = IRsend::defaultBits(protocol). repeat = extra frames (library minimum still applies). */
esp_err_t irlib_send_value(int protocol, uint64_t value, uint16_t bits, uint16_t repeat);
/* Raw timings (us, mark first). khz 0 → 38. count = times sent (0 → 1). */
esp_err_t irlib_send_raw(const uint16_t *d, size_t n, uint16_t khz, uint8_t count);
// Flipper .ir "parsed" signal → protocol/value/bits/repeat. ESP_ERR_NOT_SUPPORTED if unknown.
esp_err_t irlib_from_flipper(const char *proto, uint32_t address, uint32_t command,
                             int *protocol, uint64_t *value, uint16_t *bits, uint16_t *repeat);
/* Run fn(arg) on the IR worker task without waiting (e.g. from an esp_timer callback).
 * Functions running on the worker may call the irlib send functions (they execute inline). */
esp_err_t irlib_run_async(void (*fn)(void *arg), void *arg);

#ifdef __cplusplus
}
#endif
