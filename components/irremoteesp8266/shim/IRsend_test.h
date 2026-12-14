// Replacement for IRremoteESP8266's test/IRsend_test.h.
// In UNIT_TEST mode every protocol class sends through an "IRsendTest";
// this version records the generated mark/space timings into a global
// buffer instead of driving a GPIO, so they can be replayed on the RMT.
#ifndef IRSEND_TEST_SHIM_H_
#define IRSEND_TEST_SHIM_H_

#include <stdint.h>
#include "IRrecv.h"
#include "IRsend.h"

struct ir_capture_t {
  uint32_t *buf;     // even index = mark, odd index = space (microseconds)
  uint16_t n;
  uint16_t cap;
  uint32_t freq;     // carrier in Hz, 0 = unmodulated
  bool overflow;
};

extern ir_capture_t g_ir_capture;
void ir_capture_reset(uint32_t *buf, uint16_t cap);

class IRsendTest : public IRsend {
 public:
  decode_results capture;  // referenced by IRac's unit-test hooks only

  explicit IRsendTest(uint16_t pin, bool inverted = false,
                      bool use_modulation = true)
      : IRsend(pin, inverted, use_modulation) {}

  void makeDecodeResult(uint16_t offset = 0) { (void)offset; }

  uint16_t mark(uint16_t usec) override;
  void space(uint32_t usec) override;
};

#endif  // IRSEND_TEST_SHIM_H_
