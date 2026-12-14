#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include "esp_err.h"

#ifdef __cplusplus
extern "C" {
#endif

/*
 * Low level IR I/O on the RMT peripheral (1 us resolution).
 * A frame is a list of durations in microseconds, alternating
 * mark (LED on / carrier) and space (LED off), starting with a mark.
 */
#define IR_MAX_SEND 4096   /* max durations per transmitted frame sequence */
#define IR_RX_MAX 1024     /* max durations delivered per received frame */

typedef void (*ir_rx_cb_t)(const uint32_t *durations, size_t n);

/* rx_gpio < 0: transmit only (no receiver fitted). carrier_hz: default carrier. */
esp_err_t ir_init(int tx_gpio, int rx_gpio, uint32_t carrier_hz);
/*
 * Thread safe. Blocks until the frame sequence has been sent `count` times (0 is treated as 1).
 * carrier_hz: carrier for this frame, 0 = no carrier (unmodulated LED).
 * A trailing gap of at least 20 ms is always sent after the sequence.
 */
esp_err_t ir_send(const uint32_t *durations, size_t n, uint8_t count, uint32_t carrier_hz);
/* Default carrier passed to ir_init(). */
uint32_t ir_default_carrier(void);
/* Called from the IR RX task for every frame received (own transmissions are ignored). */
void ir_set_rx_callback(ir_rx_cb_t cb);
bool ir_has_receiver(void);

#ifdef __cplusplus
}
#endif
