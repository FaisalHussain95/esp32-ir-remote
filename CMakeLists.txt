# ESP32-S3 standalone IR remote (ESP-IDF)
cmake_minimum_required(VERSION 3.16)

# Firmware version: CI passes FW_VERSION, local builds use version.txt.
if(DEFINED ENV{FW_VERSION} AND NOT "$ENV{FW_VERSION}" STREQUAL "")
    set(PROJECT_VER "$ENV{FW_VERSION}")
else()
    file(STRINGS "${CMAKE_CURRENT_LIST_DIR}/version.txt" PROJECT_VER LIMIT_COUNT 1)
endif()

include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(ir-remote)
