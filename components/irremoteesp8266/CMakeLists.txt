# IRremoteESP8266 built for ESP-IDF without Arduino.
#
# The library is compiled in its host ("UNIT_TEST") mode, where it has no
# Arduino dependency and every pulse goes through the virtual
# IRsend::mark()/space(). Our shim (shim/IRsend_test.h) records those pulses;
# the firmware then plays them on the ESP32-S3 RMT peripheral.
# Run tools/fetch_deps.sh first to download the library.
set(lib_dir "${CMAKE_CURRENT_LIST_DIR}/IRremoteESP8266/src")
if(NOT EXISTS "${lib_dir}/IRac.cpp")
    message(FATAL_ERROR "IRremoteESP8266 missing: run tools/fetch_deps.sh")
endif()
file(GLOB lib_srcs "${lib_dir}/*.cpp")

idf_component_register(
    SRCS ${lib_srcs} "ir_capture.cpp"
    INCLUDE_DIRS "shim" "IRremoteESP8266/src"
)
# Must be PUBLIC: class layouts differ with UNIT_TEST, users must agree.
target_compile_definitions(${COMPONENT_LIB} PUBLIC UNIT_TEST=1)
# Never take the library's Arduino/ESP32 code paths (GPIO timers, Arduino.h), even if a
# toolchain predefines these macros.
target_compile_options(${COMPONENT_LIB} PUBLIC -UESP32 -UESP8266 -UARDUINO)
# Third-party code: don't fail the build on its warnings.
target_compile_options(${COMPONENT_LIB} PRIVATE -w -Wno-error)
