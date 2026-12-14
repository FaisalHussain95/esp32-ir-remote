#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include "esp_err.h"
#include "irlib.h"

#ifdef __cplusplus
extern "C" {
#endif

/*
 * Air conditioners, any brand supported by IRremoteESP8266's IRac.
 * Up to AC_MAX units, persisted in NVS ("ac"/"units"). Each unit keeps its own IRac
 * instance in irlib, so toggle-style protocols (swing/power toggles) stay in sync.
 */
#define AC_MAX 8   /* must equal IRLIB_AC_UNITS */

typedef struct {
    char name[24];
    int16_t protocol;      /* decode_type_t */
    int16_t model;         /* -1 = protocol default */
    irlib_ac_state_t st;
} ac_unit_t;

void ac_init(void);                  /* after irlib_init(); creates "Living room AC" / TCL112AC if none stored */
int  ac_count(void);
bool ac_get(int idx, ac_unit_t *out);
esp_err_t ac_set_state(int idx, const irlib_ac_state_t *st);           /* store + send */
esp_err_t ac_resend(int idx);
int  ac_configure(int idx, const char *name, int protocol, int16_t model); /* idx -1 = add; returns idx or -1 */
esp_err_t ac_remove(int idx);        /* ESP_ERR_INVALID_STATE when removing the last unit */
esp_err_t ac_try(int protocol, int16_t model, const irlib_ac_state_t *st); /* send without saving (brand finder) */

/* Sleep timer: turn the unit off after `minutes` (0 cancels, max 24 h). */
void ac_set_off_timer(int idx, uint32_t minutes);
uint32_t ac_off_timer_remaining_s(int idx);

/* Names used by the JSON API. *_from_name: mode/fan return -1 when unknown;
 * swingv/swingh return -2 when unknown (-1 is the valid value "off"). */
const char *ac_mode_name(int m);   int ac_mode_from_name(const char *s);   /* "auto","cool","heat","dry","fan_only" */
const char *ac_fan_name(int f);    int ac_fan_from_name(const char *s);    /* "auto","min","low","medium","high","max","medium_high" */
const char *ac_swingv_name(int v); int ac_swingv_from_name(const char *s); /* "off","auto","highest","high","middle","low","lowest","upper_middle" */
const char *ac_swingh_name(int v); int ac_swingh_from_name(const char *s); /* "off","auto","left_max","left","middle","right","right_max","wide" */

#ifdef __cplusplus
}
#endif
