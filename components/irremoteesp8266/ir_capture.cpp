#include "IRsend_test.h"

ir_capture_t g_ir_capture = {};

void ir_capture_reset(uint32_t *buf, uint16_t cap) {
  g_ir_capture.buf = buf;
  g_ir_capture.n = 0;
  g_ir_capture.cap = cap;
  g_ir_capture.freq = 38000;
  g_ir_capture.overflow = false;
}

uint16_t IRsendTest::mark(uint16_t usec) {
  ir_capture_t &c = g_ir_capture;
  if (usec == 0 || c.buf == nullptr) return 0;
  if (c.n == 0) c.freq = modulation ? _freq_unittest : 0;
  if (c.n & 1) {                // last entry is a mark: extend it
    c.buf[c.n - 1] += usec;
  } else if (c.n < c.cap) {
    c.buf[c.n++] = usec;
  } else {
    c.overflow = true;
  }
  return 1;
}

void IRsendTest::space(uint32_t usec) {
  ir_capture_t &c = g_ir_capture;
  if (usec == 0 || c.buf == nullptr || c.n == 0) return;  // no leading space
  if ((c.n & 1) == 0) {         // last entry is a space: extend it
    c.buf[c.n - 1] += usec;
  } else if (c.n < c.cap) {
    c.buf[c.n++] = usec;
  } else {
    c.overflow = true;
  }
}
