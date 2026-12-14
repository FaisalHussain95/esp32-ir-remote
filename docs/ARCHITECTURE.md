# Architecture & team contract

Standalone ESP32-S3 (N16R8: 16 MB flash, 8 MB octal PSRAM) Wi-Fi IR remote, **native ESP-IDF v5.5.x** (no ESPHome, no Arduino).
Goal: control **any AC** and **any TV / IR device** from a phone browser, with no IR receiver required.

## Hardware (fixed)
- IR LED driver: GPIO4 → 1 kΩ → 2N2222A base; 5 V → 47 Ω → IR LED → collector; emitter GND. Not inverted, 50 % carrier duty.
- IR receiver (optional, not used for now): VS1838B OUT → GPIO14, active low. `CONFIG_IR_RX_GPIO=-1` disables it.

## How "any AC / any TV" works
- `components/irremoteesp8266`: IRremoteESP8266 v2.9.0 (fetched by `tools/fetch_deps.sh`, never committed) compiled in its
  Arduino-free `UNIT_TEST` mode. `shim/IRsend_test.h` records every `mark()/space()` into `g_ir_capture`
  (uint32 µs durations, even index = mark, plus carrier Hz). The firmware replays the capture on the RMT.
- **ACs**: `IRac` (66 protocol families, hundreds of brands) from one common state (power, mode, temp, fan, swing V/H,
  turbo, quiet, econo, light, filter, clean, beep, sleep). Default unit: Dawlance = `TCL112AC`.
- **TVs / other devices**: `IRsend::send(protocol, value, bits, repeat)` (NEC, SAMSUNG, SONY, RC5, RC6, PANASONIC, JVC,
  SHARP, …), raw timings, Pronto hex (converted to raw in the browser), and Flipper Zero `.ir` file import
  (parsed NEC/NECext/Samsung32/SIRC/SIRC15/SIRC20/RC5/RC5X/RC6 converted on device; `type: raw` stored as raw).
- Built-in presets (`main/web/presets.json`) for common TV brands, created as normal library codes in one click.

## Module ownership
| Owner    | Files |
|----------|-------|
| Lead dev | `components/**`, `main/irlib.h`, `main/irlib.cpp`, `main/ir.{h,c}`, `main/ac.{h,c}`, `main/codes.{h,c}`, `main/schedule.{h,c}`, `main/main.c`, `main/CMakeLists.txt`, `CMakeLists.txt`, `sdkconfig.defaults`, `partitions.csv`, `.github/workflows/*`, `tools/**` |
| Dev      | `main/web.{h,c}`, `main/web/index.html` |
| PO       | `README.md`, `main/web/presets.json`, `docs/ACCEPTANCE.md`, `docs/USER_GUIDE.md` |

Already written (owners may modify): `app_config.*`, `wifi_mgr.*`, `captive_dns.*`, `improv.*`, `ir.*`, `codes.*`, `schedule.*`, `ac.*` (old single-TCL112 version: to be replaced), `web.c` (old API: to be updated).

## C interfaces (lead dev implements, dev consumes)

```c
// irlib.h  (C API over the C++ library; all IR goes through one worker task with a 16 KB stack)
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
int  irlib_protocol_from_name(const char *name);                // -1 if unknown
int  irlib_ac_models(int protocol, int16_t *ids, const char **names, int max); // named models (may be 0)
int16_t irlib_model_from_name(const char *name);                // IRac::strToModel, -1 default
void irlib_ac_default_state(irlib_ac_state_t *st);              // on, cool, 24 C, auto fan, swing off
esp_err_t irlib_send_ac(int unit, int protocol, int16_t model, const irlib_ac_state_t *st); // unit 0..AC_MAX-1 keeps toggle history
esp_err_t irlib_send_value(int protocol, uint64_t value, uint16_t bits, uint16_t repeat);
esp_err_t irlib_send_raw(const uint16_t *d, size_t n, uint16_t khz, uint8_t count); // count = times sent
// Flipper .ir "parsed" signal → protocol/value/bits/repeat. ESP_ERR_NOT_SUPPORTED if unknown.
esp_err_t irlib_from_flipper(const char *proto, uint32_t address, uint32_t command,
                             int *protocol, uint64_t *value, uint16_t *bits, uint16_t *repeat);
```

```c
// ir.h changes: durations become uint32, carrier per frame (0 = no carrier)
esp_err_t ir_send(const uint32_t *durations, size_t n, uint8_t count, uint32_t carrier_hz);
#define IR_MAX_SEND 4096   // max durations per transmitted frame sequence
```

```c
// ac.h  (multiple AC units, persisted in NVS "ac"/"units")
#define AC_MAX 8
typedef struct { char name[24]; int16_t protocol; int16_t model; irlib_ac_state_t st; } ac_unit_t;
void ac_init(void);                  // creates "Living room AC" / TCL112AC if none stored
int  ac_count(void);
bool ac_get(int idx, ac_unit_t *out);
esp_err_t ac_set_state(int idx, const irlib_ac_state_t *st);           // store + send
esp_err_t ac_resend(int idx);
int  ac_configure(int idx, const char *name, int protocol, int16_t model); // idx -1 = add; returns idx or -1
esp_err_t ac_remove(int idx);
esp_err_t ac_try(int protocol, int16_t model, const irlib_ac_state_t *st); // send without saving (brand finder)
void ac_set_off_timer(int idx, uint32_t minutes);  uint32_t ac_off_timer_remaining_s(int idx);
const char *ac_mode_name(int m); int ac_mode_from_name(const char *s);    // "auto","cool","heat","dry","fan_only"
const char *ac_fan_name(int f);  int ac_fan_from_name(const char *s);     // "auto","min","low","medium","high","max","medium_high"
const char *ac_swingv_name(int v); int ac_swingv_from_name(const char *s); // "off","auto","highest","high","middle","low","lowest","upper_middle"
const char *ac_swingh_name(int v); int ac_swingh_from_name(const char *s); // "off","auto","left_max","left","middle","right","right_max","wide"
```

```c
// codes.h  (library of device buttons on LittleFS, PSRAM index, CODES_MAX 1000)
typedef enum { CODE_RAW = 0, CODE_PROTO = 1 } code_kind_t;
typedef struct {
    int id; char name[32]; char device[24];
    uint8_t kind;        // code_kind_t
    uint8_t repeat;      // PROTO: library repeat (extra frames, 0..5). RAW: extra sends (0..5)
    int16_t protocol;    // PROTO
    uint16_t bits;       // PROTO
    uint64_t value;      // PROTO
    uint16_t khz;        // RAW carrier, 0 → 38
    uint16_t n;          // RAW durations
} code_info_t;
// codes_init/list/add/update_meta/delete/send/get_raw/send_info/storage_info/count as today, with this struct.
// Learn mode stays (raw only, needs a receiver): codes_set_learn/codes_learn_enabled/codes_last_capture.
```

```c
// schedule.h: sched_t gains uint8_t ac_idx; actions: 0 AC off, 1 AC on (mode/temp/fan), 2 send code.
```

## REST API (dev implements in web.c; all JSON; basic auth when a password is set)

| Method | Path | Body / response |
|---|---|---|
| GET | `/` | index.html |
| GET | `/presets.json` | presets file (embedded) |
| GET | `/api/state` | `{acs:[{idx,name,protocol,protocol_name,model,state:{power,mode,temp,celsius,fan,swingv,swingh,quiet,turbo,econo,light,filter,clean,beep,sleep},off_timer_s}], learn, has_rx, capture?, device:{name,friendly,tz,auth_user,auth,version,idf,ip,ssid,rssi,ap,ap_ssid,uptime_s,heap,psram,time,codes,codes_max,fs_total,fs_used}}` |
| GET | `/api/protocols` | `[{id,name,ac,state,bits}]` |
| GET | `/api/ac/models?protocol=NAME` | `[{id,name}]` |
| POST | `/api/ac` | `{idx, power?, toggle?, resend?, mode?, temp?, fan?, swingv?, swingh?, quiet?, turbo?, econo?, light?, filter?, clean?, beep?, sleep?}` → `{ok, ac:{…}}` |
| POST | `/api/ac/config` | `{idx (-1 add), name, protocol (name), model (number or name)}` → `{ok, idx}` |
| POST | `/api/ac/remove` | `{idx}` |
| POST | `/api/ac/try` | `{protocol, model?, power?, mode?, temp?}` sends once without saving |
| POST | `/api/ac/timer` | `{idx, minutes}` (0 cancels) |
| GET | `/api/codes` | `[{id,name,device,kind:"raw"|"proto",protocol,bits,value:"0x…",repeat,khz,n}]` (streamed) |
| GET | `/api/codes/export` | same + `raw:[…]` for raw codes (download) |
| POST | `/api/codes` | one of: `{name,device,repeat,protocol,value:"0x…",bits?}` · `{name,device,repeat,raw:[…],khz?}` · `{name,device,flipper:{protocol,address,command}}` · `{name,device,from_capture:true}` → `{ok,id}` |
| POST | `/api/codes/send` | `{id}` or any code body above (test without saving) |
| POST | `/api/codes/update` | `{id, name?, device?, repeat?}` |
| POST | `/api/codes/delete` | `{id}` or `{device}` (whole device) |
| POST | `/api/learn` · GET `/api/capture` | learn mode (only if a receiver is configured) |
| GET/POST | `/api/schedules` | array of `{enabled,hour,minute,days(bit0=Sun),action(0 off,1 on,2 code),ac_idx,mode,temp,fan,code_id}` (max 16) |
| GET | `/api/wifi/scan` · POST `/api/wifi` `{ssid,password}` · POST `/api/wifi/forget` | |
| POST | `/api/settings` | `{name, friendly, tz, auth_user, auth_pass}` |
| POST | `/api/ota` | raw `.ota.bin` body; rejects factory images |
| POST | `/api/restart` · `/api/factory_reset` `{confirm:true, keep_codes}` | |

64-bit values travel as hex strings (`"0x20DF10EF"`) to avoid JS precision loss.

## presets.json format (PO writes, dev's UI consumes)
```json
{ "version": 1,
  "devices": [
    { "category": "TV", "brand": "Samsung", "model": "Most Samsung TVs (2008+)", "protocol": "SAMSUNG", "bits": 32, "repeat": 0,
      "confidence": "high",
      "buttons": [ { "name": "Power", "value": "0xE0E040BF" } ] } ],
  "ac_brands": [ { "brand": "Dawlance", "protocol": "TCL112AC", "model": null, "note": "Mega T3 inverter, tested" } ] }
```
`ac_brands` maps brand names to IRac protocol names (+ optional model name) for the AC "brand picker".

## CI (lead dev)
`.github/workflows/build.yml`: on PR, push to `main`, tags `v*`, manual. Uses the official `espressif/esp-idf-ci-action@v1`
(IDF `v5.5.6`, pinned in workflow `env`), runs `tools/fetch_deps.sh` first, produces
`ir-remote-esp32s3-<ver>.factory.bin` (merged, flash at 0x0) and `.ota.bin`. Every push to `main` (= merged PR) and
every `v*` tag creates a GitHub Release (`v<version.txt>.<run_number>` for main). Pages job publishes an ESP Web Tools
installer (improv). Note: the CI action runs `bash -c '…'` with the command in single quotes: never use `'` in `command`.
