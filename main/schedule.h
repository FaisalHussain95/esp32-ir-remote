#pragma once
#include <stdbool.h>
#include <stdint.h>
#include "esp_err.h"

#ifdef __cplusplus
extern "C" {
#endif

/* Weekly schedules, evaluated in local time (TZ from settings, time from SNTP). */
#define SCHED_MAX 16

typedef enum { SCHED_AC_OFF = 0, SCHED_AC_ON = 1, SCHED_SEND_CODE = 2 } sched_action_t;

typedef struct {
    uint8_t enabled;
    uint8_t hour, minute;
    uint8_t days;      /* bit 0 = Sunday ... bit 6 = Saturday */
    uint8_t action;    /* sched_action_t */
    uint8_t mode, temp, fan; /* for SCHED_AC_ON: irlib mode (0..4), degrees, irlib fan (0..6) */
    int16_t code_id;   /* for SCHED_SEND_CODE */
    uint8_t ac_idx;    /* AC unit for SCHED_AC_OFF / SCHED_AC_ON */
} sched_t;

void schedule_start(void);
int schedule_get(sched_t *out);              /* returns count */
esp_err_t schedule_set(const sched_t *in, int n);
bool schedule_time_valid(void);

#ifdef __cplusplus
}
#endif
