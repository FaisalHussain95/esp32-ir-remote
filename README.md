# ESP32 Wi-Fi IR Remote

A standalone Wi-Fi infrared remote built on an **ESP32-S3-N16R8**. Flash it once, join it to your Wi-Fi, and control
your **air conditioners, TVs and other IR devices from the browser on your phone**. No app, no cloud and no IR
receiver are needed.

The firmware is native **ESP-IDF v5.5** (not Arduino or ESPHome). The IR protocol engine is
[IRremoteESP8266](https://github.com/crankyoldgit/IRremoteESP8266) v2.9.0, which knows 66 AC protocol families
(hundreds of brands) and dozens of TV/consumer protocols. The firmware encodes the IR frames itself, so you only pick
your brand: there is nothing to "learn".

The project started with a **Dawlance Mega T3 inverter AC**, which uses the `TCL112AC` protocol. That brand is the
default.

---

## Features

- **Any AC**: pick the brand (130+ brand/remote entries mapped to 65 protocols) or run the **Find my AC wizard**,
  which tries the protocols one after another until your AC beeps. You get the full state: power, mode, temperature,
  fan, vertical and horizontal swing, turbo, quiet, econo, light, filter, clean, beep and sleep.
- **Several ACs**: up to 8 units (for example "Bedroom", "Lounge"), each with its own brand and remembered state.
- **Sleep / off timer** per AC, and **weekly schedules** (AC on with mode/temp/fan, AC off, or send any saved button).
- **TVs and other devices**:
  - built-in **presets** (Samsung, LG, Sony, Panasonic, Philips, Toshiba, RGB LED strips) added in one tap;
  - **manual codes** (protocol + hex value, e.g. `NEC 0x20DF10EF`);
  - **Pronto hex** paste;
  - **Flipper Zero `.ir` file import**, which gives you thousands of remotes from
    [Flipper-IRDB](https://github.com/Lucaslhm/Flipper-IRDB);
  - **backup and restore** of all saved buttons as a JSON file.
- **Phone-first web UI** served by the device (`http://ir-remote.local` or its IP address).
- **Easy setup**: a setup hotspot with a captive portal, or **Improv Wi-Fi** straight from the browser installer.
- **OTA updates** from the phone (upload the `.ota.bin`), with **automatic rollback** if the new firmware does not
  boot correctly.
- **Optional password** (HTTP basic auth) for the web UI and API.
- **CI**: every merge to `main` publishes a GitHub Release with ready-to-flash binaries, plus a one-click web installer
  on GitHub Pages.

---

## Hardware

### Bill of materials

| Qty | Part | Notes |
|---|---|---|
| 1 | ESP32-S3-N16R8 dev board (16 MB flash, 8 MB PSRAM) | e.g. ESP32-S3-DevKitC-1 N16R8 clone with USB-C |
| 1 | IR LED, 940 nm, 5 mm | e.g. TSAL6200 or any 940 nm IR LED. A wide-angle LED helps for a whole room. |
| 1 | 2N2222A NPN transistor | or P2N2222A (different pinout: see below) |
| 1 | 1 kΩ resistor | base resistor |
| 1 | 47 Ω resistor (1/4 W) | LED current limit, about 70 mA continuous, short pulses |
| 1 | 5 V USB power supply + cable | any phone charger (500 mA or more) |
| optional | VS1838B IR receiver | on GPIO14, **reserved for future learning**. Not needed today. |
| | Breadboard or perfboard, wires | |

### Wiring

```
   ESP32-S3                                  5V
   --------                                   |
                                            [47 Ω]
                                              |
                                          IR LED anode (+, long leg)
                                              |
                                          IR LED cathode (-, short leg)
                                              |
                                              C  (collector)
   GPIO4 ----------[1 kΩ]------------- B  2N2222A
                                              E  (emitter)
                                              |
   GND -------------------------------------- +---- GND
```

Step by step:

1. **GPIO4** → **1 kΩ** → transistor **base (B)**.
2. Transistor **emitter (E)** → **GND**.
3. **5V** → **47 Ω** → IR LED **anode** (long leg).
4. IR LED **cathode** (short leg, flat side of the LED rim) → transistor **collector (C)**.

The transistor switches the LED from the 5 V rail, so the LED gets much more current than a GPIO pin could supply.
More current means more range.

### 2N2222A pinout (TO-92)

Hold the transistor with the **flat face toward you** and the legs pointing down:

```
     2N2222A (most makers)         P2N2222A (ON Semi etc.)
      _______                       _______
     |  flat |                     |  flat |
     |_______|                     |_______|
      |  |  |                       |  |  |
      E  B  C                       C  B  E
```

> **Warning:** the **P2N2222A is reversed (C-B-E)**. Check the marking on your part and its datasheet. If you swap
> collector and emitter, the LED will be very weak or will not light at all.

### Optional IR receiver (future learning)

VS1838B: OUT → **GPIO14**, VCC → 3.3 V, GND → GND. The firmware does not need it today. It is reserved for a future
"learn from the original remote" feature.

---

## 🚧 Work in progress: standalone battery puck

The current build is a dev board on a breadboard (see [Hardware](#hardware)). The next version is a small, battery-powered
puck that covers a whole room with IR. Nothing below is final; it is the plan being worked on.

### 1. Hardware selection

| Status | Item | Current choice |
|---|---|---|
| ✅ chosen | Board | **ESP32-C3 SuperMini** (ESP32-C3FH4, 4 MB, no PSRAM, ~500 codes). Needs a C3 build target; check its Wi-Fi range early (weak PCB antenna on some batches) |
| ✅ chosen | Power-off method | **MOSFET soft-latch, fully off on battery**: button powers on, a GPIO holds power, firmware releases it to turn off. **USB plugged in forces it on** in hardware |
| ✅ chosen | IR LEDs | **5 × Vishay TSAL6400** 940 nm: 4 around the rim at 90° (tilted 15° up) + 1 pointing at the ceiling for wall/ceiling bounce |
| ✅ chosen | LED driver | **AO3400A** logic-level N-MOSFET (replaces the 2N2222A), one resistor per LED (~300 mA peak each), **1000 µF** low-ESR capacitor |
| ✅ chosen | Battery | **Vapcell H16 INR18350**, 1600 mAh Li-ion (unprotected, so protection is on the PCB), in a holder |
| ✅ chosen | Charger | **TI BQ24074** with power path, USB-C 5 V, **800 mA** charge (cell max 1120 mA), NTC on the cell |
| ✅ chosen | Protection / 3.3 V | **DW01A + FS8205A** cell protection · **TLV75733P** 1 A LDO for the ESP32 |
| ✅ chosen | Status LED | 1 × WS2812B RGB |
| ✅ chosen | Button | 1 tactile button: powers on through the latch, then read by the firmware |
| ⏳ later | IR receiver | VS1838B / TSOP38238, optional, for learning codes |

Estimates still to confirm in testing: 10–15 m direct range, ~16–40 h on per charge, ~5 µA when off, ≤ 70 g total.

#### Power design

Full specification: **[docs/hardware/POWER_SPEC.md](docs/hardware/POWER_SPEC.md)** (requirements, rails, charger and latch
settings, pin map, power budget, BOM, test plan).

```
USB-C 5V ─► BQ24074 ─► SYS ─► latch ─► SYS_SW ─┬─► TLV75733P ─► 3V3 ─► ESP32-C3 SuperMini
               │                               ├─► IR LED driver (5 × TSAL6400, 1000 µF)
               └─► VBAT ◄─ DW01A/FS8205A ◄─ H16 └─► WS2812B
```

| Rail | Voltage | Live |
|---|---|---|
| VBUS | 5 V | When plugged in |
| VBAT | 3.0–4.2 V | Always |
| SYS | ~4.4 V on USB, battery voltage otherwise | Always |
| SYS_SW | 3.3–4.4 V | When on (button, firmware HOLD, or USB) |
| 3V3 | 3.3 V | When on |

- **On battery:** the button turns it on, the firmware holds it on and turns it off when idle. Off draws only ~5 µA.
- **On USB:** always on, in hardware; charges whether on or off; unplugging doesn't reset it.

### 2. Firmware for the puck

- [ ] ESP32-C3 build target (4 MB partitions, no PSRAM, Wi-Fi setup over USB Serial/JTAG) next to the S3 one
- [ ] Power manager: set HOLD at boot, release it to power off; idle auto-off (off / 2 / 5 / 15 min) on battery only;
  USB present (BQ24074 PGOOD) disables auto-off; charging state from CHG
- [ ] Fast boot: reuse the last Wi-Fi channel/BSSID so the web app is reachable a few seconds after pressing the button
- [ ] Timers while off: sleep/off timers use the AC's own built-in timer command where the protocol has one
- [ ] Keepalive: an open, focused web app tab keeps the box awake; "turning off in 30 s" warning
- [ ] Battery level (1 MΩ divider on VBAT) in the top bar; warning at 3.4 V, power off at 3.3 V
- [ ] Status LED: blue = connecting, **green = web app ready**, amber blink = setup network, white flash = IR sent, red = low battery
- [ ] Button: short press = wake / extend, hold 5 s = forget Wi-Fi and open setup network, hold 15 s = factory reset (remotes kept)
- [ ] Carrier duty 33 % option for the multi-LED driver
- [x] Wi-Fi fallback: setup network starts automatically if the saved Wi-Fi isn't found (already in the firmware)

### 3. PCB design

- [x] Power specification: [docs/hardware/POWER_SPEC.md](docs/hardware/POWER_SPEC.md)
- [ ] Schematic: USB-C, BQ24074, DW01A/FS8205A, latch, LDO, LED driver (AO3400A, 5 LEDs, 8.2 Ω, 1000 µF), WS2812B, button, dividers
- [ ] Stage 1: perfboard with the Adafruit bq24074 breakout, hand-wired latch and LED driver, to validate range, current and power behaviour
- [ ] Stage 2: small round KiCad PCB that fits the puck (assembled), with the SuperMini soldered on and the rim LEDs on short leads
- [ ] Range and bounce test results across a real room, then tune resistor values

### 4. 3D enclosure

- [x] Modeller brief: [docs/ENCLOSURE_PROMPT.md](docs/ENCLOSURE_PROMPT.md) (parametric puck, Ø 70–80 mm, base + top shell, wall mount)
- [ ] Parametric model (Fusion 360 / Onshape / OpenSCAD) with STEP and STL files in `hardware/enclosure/`
- [ ] Test prints in PETG; clear PETG disc for the top LED, light pipe for the status LED
- [ ] IR window test (phone front camera, then a real range test against the AC)
- [ ] Wall plate and desk stand variants

---

## Flashing (first time)

Download the latest **`ir-remote-esp32s3-<version>.factory.bin`** from the
[Releases](../../releases/latest) page. The factory image contains the bootloader, partition table and app, and is
flashed at address **0x0**.

### Option A: from an Android phone (ESPFlash)

1. Install **ESPFlash** (an ESP flasher app for Android) from the Play Store.
2. Download the `.factory.bin` onto the phone.
3. Connect the ESP32-S3 to the phone with a **USB-C OTG** cable (use the board's USB port, the one marked *USB*
   or *COM*, either works with most boards).
4. In ESPFlash: choose the chip/port, select the `.factory.bin`, and set the **address to `0x0`**.
5. Turn on **Erase flash** (erase first) for the first install.
6. Tap **Flash**. If it fails or stalls, **disable "high-speed mode"** (use a lower baud rate such as 115200) and try
   again. If the board is not detected, hold **BOOT**, tap **RESET** (EN), release **BOOT**, and retry.
7. When done, press **RESET**.

### Option B: from a computer with Chrome or Edge (web installer)

1. Open the project's **GitHub Pages installer**: `https://<your-github-user>.github.io/<repo>/`.
2. Plug the board into the computer by USB, click **Install**, pick the serial port, and confirm.
3. After flashing, the installer offers **Wi-Fi setup over Improv**: choose your network and enter its password,
   and you're done. You can skip the hotspot step below.

### Option C: esptool (any OS)

```bash
esptool.py --chip esp32s3 erase_flash
esptool.py --chip esp32s3 write_flash 0x0 ir-remote-esp32s3-<version>.factory.bin
```

---

## First Wi-Fi setup

If the device has no Wi-Fi saved (or cannot reach the saved network for a while) it starts an **open setup
hotspot**:

1. On the phone, join the Wi-Fi network **`ir-remote-XXXX`** (XXXX = last 4 hex digits of the device MAC).
2. A captive-portal page should pop up. If not, open **http://192.168.4.1** in the browser.
3. Pick your home network, enter the password, save.
4. The device joins your Wi-Fi. Reconnect the phone to your home Wi-Fi and open **http://ir-remote.local**. If
   `.local` names do not work on your phone (older Android), use the IP address shown on the setup page or in your
   router's client list.

The setup hotspot turns itself off after you are connected and nobody is using it.

**Improv**: when flashing from the web installer you can set Wi-Fi directly over USB (Improv Serial). There is no
hotspot step.

---

## Using the web UI

Open `http://ir-remote.local` (or the IP) on the phone. Tip: in Chrome use **⋮ → Add to Home screen** so it opens
like an app.

- **AC tab**: one card per AC. Tap power, mode, temperature, fan and swing. Each tap sends the complete state, the
  way a real AC remote does. The **sleep timer** turns the AC off after N minutes.
- **Add an AC**: *Add AC* → choose the brand from the list. If you don't know the brand, or the brand doesn't
  respond, use **Find my AC**: point the device at the AC, and the wizard sends a "power on, cool, 24 °C" command in
  each protocol. Tap **It worked** when the AC beeps, and the wizard saves that protocol.
- **Devices tab**: your TVs and other devices, one button grid per device.
- **Schedules**: e.g. "Mon-Fri 06:30 AC off", "Every day 22:00 Bedroom AC on, cool 26 °C". Set your time zone in
  *Settings* first.
- **Settings**: device name, time zone, optional password, Wi-Fi, firmware update, backup/restore, restart, factory
  reset.

### Adding a TV or other device

- **Preset**: *Add device → Preset* → choose e.g. *Samsung TV*. All its buttons are created at once. Test Power.
  Presets marked *medium* confidence may need some buttons fixed by hand.
- **Manual code**: enter the protocol (`NEC`, `SAMSUNG`, `SONY`, `RC5`, `RC6`, `PANASONIC`, `JVC`, `SHARP`, ...), the
  hex value and the bits. Sony needs repeat 2.
- **Pronto hex**: paste a code starting with `0000 006D ...` (from remotecentral.com, manuals, etc.).
- **Flipper Zero `.ir` file**: download a file for your device from
  **[Flipper-IRDB](https://github.com/Lucaslhm/Flipper-IRDB)** (e.g. `TVs/Haier/...ir`) and import it. Every button in
  the file becomes a saved button. Both *parsed* (NEC, NECext, Samsung32, SIRC, RC5, RC6 ...) and *raw* signals are
  supported.
- **Backup / restore**: *Settings → Export codes* downloads a JSON file. *Import* restores it on the same or another
  device.

---

## Firmware updates (OTA from the phone)

1. Download **`ir-remote-esp32s3-<version>.ota.bin`** from Releases onto the phone.
2. Web UI → *Settings → Firmware update* → choose the `.ota.bin` → *Upload*.
3. The device restarts into the new version. If the new firmware fails to start, the bootloader **rolls back** to
   the previous version automatically.

Use the `.ota.bin` only. The device rejects the `.factory.bin` for OTA. Your ACs, codes, schedules and Wi-Fi
settings are kept.

---

## Building locally

Requirements: **ESP-IDF v5.5.6** (installed and exported, `idf.py` on PATH), git, bash.

```bash
git clone https://github.com/<you>/<repo>.git
cd <repo>
tools/fetch_deps.sh            # fetches IRremoteESP8266 v2.9.0 (pinned commit) into components/
idf.py set-target esp32s3
idf.py build
idf.py -p /dev/ttyACM0 flash monitor     # COMx on Windows
```

`tools/fetch_deps.sh` is safe to re-run. The library is not committed to this repository.

---

## CI and releases

The `.github/workflows/build.yml` workflow:

| Trigger | What happens |
|---|---|
| Pull request | Builds the firmware (artifacts attached to the run) and acts as a merge check |
| Push / merge to `main` | Builds and creates a **GitHub Release `v<version.txt>.<run number>`** with the `.factory.bin` and `.ota.bin` |
| Tag `v*` | Builds and creates a release for that tag |
| Manual (*Run workflow*) | Builds on demand |

To bump the version, edit `version.txt` (e.g. `1.0` → `1.1`). The run number makes every release unique.

The pages job publishes the **ESP Web Tools installer** (with Improv) for the latest build.

### One-time GitHub Pages setup

Repository **Settings → Pages → Build and deployment → Source: GitHub Actions**. The installer appears at
`https://<user>.github.io/<repo>/` after the next push to `main`.

---

## REST API (summary)

All endpoints use JSON. When a password is set, they need HTTP basic auth. 64-bit values travel as hex strings.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/state` | All ACs with state and timers, plus device info (version, IP, RSSI, storage) |
| GET | `/api/protocols` | Protocols known to the firmware (`ac` = usable as an AC) |
| GET | `/api/ac/models?protocol=NAME` | Named remote models of an AC protocol |
| POST | `/api/ac` | Change an AC: `{idx, power?, mode?, temp?, fan?, swingv?, ...}` |
| POST | `/api/ac/config` · `/api/ac/remove` | Add/rename/change brand of an AC · remove it |
| POST | `/api/ac/try` | Send one AC command without saving (Find my AC) |
| POST | `/api/ac/timer` | `{idx, minutes}` off timer (0 cancels) |
| GET/POST | `/api/codes` | List / add saved buttons (protocol+value, raw, Flipper) |
| POST | `/api/codes/send` · `/update` · `/delete` | Send / rename / delete buttons (or a whole device) |
| GET | `/api/codes/export` | Backup of all buttons |
| GET/POST | `/api/schedules` | Weekly schedules (max 16) |
| GET | `/api/wifi/scan` · POST `/api/wifi` · `/api/wifi/forget` | Wi-Fi |
| POST | `/api/settings` | Name, time zone, password |
| POST | `/api/ota` | Raw `.ota.bin` body |
| POST | `/api/restart` · `/api/factory_reset` | Maintenance |
| GET | `/presets.json` | Built-in AC brand list and device presets |

Examples:

```bash
curl -X POST http://ir-remote.local/api/ac -d '{"idx":0,"power":true,"mode":"cool","temp":24}'
curl -X POST http://ir-remote.local/api/codes/send -d '{"protocol":"NEC","value":"0x20DF10EF","bits":32}'
```

The full contract is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Troubleshooting

| Problem | What to try |
|---|---|
| Nothing happens at all | Point the **phone camera** at the IR LED and press a button in the UI. You should see the LED flash purple/white on the screen. (Some iPhone main cameras filter IR: use the selfie camera.) No flash means wiring: check the transistor orientation (P2N2222A is C-B-E!), LED polarity and GPIO4. |
| LED flashes but the AC/TV ignores it | Check the brand/protocol. For ACs use **Find my AC**. Some brands have several remote variants (e.g. *Haier*, *Panasonic*, *LG*): try each entry. |
| Works only up close | Aim at the device's IR window, keep line of sight, use the 47 Ω resistor (not larger), and a 5 V supply. A second LED in series (with a smaller resistor) or a wide-angle LED improves coverage. |
| AC turns on but the settings are wrong | Wrong model variant of the right protocol: try the other model entries for the brand. |
| Sony TV ignores commands | Sony needs the frame repeated: use repeat **2**. |
| Philips TV reacts only every second press | RC5/RC6 use a toggle bit. Press again, or import the remote from Flipper-IRDB. |
| Can't find `ir-remote.local` | Use the IP address (router client list, or the setup page). Some Android versions don't resolve `.local`. |
| Wi-Fi changed / router replaced | After a few failed connection attempts the device starts its `ir-remote-XXXX` setup hotspot again. |
| Forgot the web password | Re-flash with *erase*, or use factory reset (this clears settings). |
| OTA rejected | Upload the `.ota.bin`, not the `.factory.bin`. |

---

## License notes

- This project's own code is licensed under the **[PolyForm Noncommercial License 1.0.0](LICENSE)**: free to use,
  study, modify and share for any **non-commercial** purpose (personal use, research, education, hobby projects,
  charities and similar). **Commercial use is not permitted** without a separate license from the author.
  Anyone redistributing it must pass on the license and the `Required Notice` line at the top of `LICENSE`.
  Note: this is a source-available license, not an OSI "open source" license, because of the non-commercial limit.
- Third-party components keep their own licenses (below); the non-commercial limit applies only to this project's code.
- **IRremoteESP8266** is licensed under **LGPL-2.1**. It is **not stored in this repository**. `tools/fetch_deps.sh`
  downloads the pinned upstream release at build time, and it is compiled as a separate component. If you
  distribute binaries, comply with LGPL-2.1, e.g. by pointing to the exact upstream source (tag `v2.9.0`, commit
  pinned in `tools/fetch_deps.sh`) and shipping its license text with the release.
- ESP-IDF is Apache-2.0. ESP Web Tools is Apache-2.0.
- The device presets contain IR codes that are publicly documented protocol data.
