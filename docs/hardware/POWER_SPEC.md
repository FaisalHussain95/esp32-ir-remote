# Puck power system: specification

Status: **draft v0.1, work in progress**. Nothing here is built or tested yet. Values marked **(verify)** come from
memory of the datasheets and must be checked against the current datasheet before ordering parts or a PCB.

Board: **ESP32-C3 SuperMini** (ESP32-C3FH4, 4 MB flash, no PSRAM). The power system is the same for a XIAO ESP32-C3/S3:
only the pin map in §9 changes.

---

## 1. Requirements

| ID | Requirement |
|---|---|
| P1 | Runs from one rechargeable cell; charges from **USB-C 5 V** (any USB-A to C or C to C charger, no PD needed) |
| P2 | **Fully off on battery: 0 µA through the load** (only the protection IC and battery divider leak, < 10 µA total) |
| P3 | **Button press turns it on**; the firmware turns it off (idle timeout, or the user asks) |
| P4 | **USB plugged in: always on, in hardware.** The firmware cannot turn it off while USB is present |
| P5 | Unplugging USB while running **does not reset** the device; it continues on battery |
| P6 | The battery **charges whether the device is on or off** |
| P7 | Supplies the **5-LED IR driver: ~1.5 A peak bursts** without resetting the ESP32 |
| P8 | Battery safety: two independent protection layers (charger limits + cell protection IC), charging stops outside 0–45 °C |
| P9 | Firmware can read the **battery voltage**, **USB present** and **charging** |

---

## 2. Battery

**Vapcell H16 INR18350**, Li-ion, unprotected flat top.

| Parameter | Value | Source |
|---|---|---|
| Nominal capacity | 1600 mAh (bench test: 1573 / 1621 mAh) | Vapcell datasheet, independent test |
| Nominal / full voltage | 3.7 V / **4.2 V** | Datasheet |
| Charge method | CC-CV | Datasheet §4.6 |
| Standard charge | 320 mA (0.2C), 48 mA cut-off, 25 °C | Datasheet §4.7 |
| **Max charge** | **1120 mA (0.7C)**, 15 mA cut-off, 25 °C | Datasheet §4.8 |
| Max continuous discharge | 5 A (8 A not continuous) | Datasheet |
| Discharge cut-off | 2.5 V | Datasheet |
| Size | ~Ø 18.4 × 35 mm (flat top), ~30 g | 18350 standard; measure the real cell |
| Mounting | **18350 spring holder/clips, or a cell with spot-welded tabs. Never solder to the cell** | — |

Design values for this project:

| Setting | Value | Why |
|---|---|---|
| Charge current | **800 mA** (0.5C) | ~70 % of the datasheet max: margin for heat inside the enclosure. ~2.5 h to full |
| Charge voltage | 4.2 V (fixed by the BQ24074) | Datasheet limit |
| Firmware low-battery warning | **3.4 V** | — |
| Firmware power-off | **3.3 V** | Far above the 2.5 V limit, longer cell life |
| Protection IC over-discharge | ~2.4 V | Last-resort hardware limit |

---

## 3. Architecture

```
USB-C ── VBUS 5V ──┬─► BQ24074 (charger + power path) ──► SYS ──► [latch] ──► SYS_SW ──┬─► TLV75733P LDO ──► 3V3 ──► ESP32-C3 SuperMini (3V3 pin)
 CC1/CC2 5.1k      │        │ BAT                                                       │                         └─► IR receiver (future)
 TVS + polyfuse    │        ▼                                                           ├─► IR LED driver (5 × TSAL6400, AO3400A, 1000 µF)
                   │   VBAT ◄── DW01A + FS8205A ◄── Vapcell H16                         └─► WS2812B status LED
                   │
                   └─► latch "USB" input (forces SYS_SW on while plugged in)
```

### Rails

| Rail | Voltage | Source | Loads | Always live? |
|---|---|---|---|---|
| **VBUS** | 5 V | USB-C | BQ24074 IN, latch USB input | When plugged in |
| **VBAT** | 3.0–4.2 V | Cell via protection | BQ24074 BAT, battery divider | **Yes** |
| **SYS** | ~4.4 V on USB **(verify)**, ≈ VBAT on battery | BQ24074 OUT | Latch | **Yes** |
| **SYS_SW** | 3.3–4.4 V | Latch output | LDO, IR LED driver, WS2812B | Only when on |
| **3V3** | 3.3 V ± 3 % | TLV75733P | ESP32-C3, IR receiver, pull-ups | Only when on |

No 5 V rail and no boost converter are needed.

---

## 4. USB-C input

| Part | Value | Notes |
|---|---|---|
| Connector | USB-C receptacle, 6-pin power-only (or 16-pin) | Mid-mount or top-mount; position set by the enclosure |
| CC1, CC2 | **5.1 kΩ to GND each** | Required, otherwise C-to-C chargers supply no power |
| TVS | SMF5.0A (or SMAJ5.0A) VBUS to GND | ESD and surges |
| Polyfuse | 1.5–2 A hold, 1206 | Short protection on VBUS |
| Bulk | 10 µF X5R on VBUS at the charger | — |

The SuperMini's own USB-C stays for flashing and logs (inside the enclosure). **Do not power the board from both ports at
once** while the SuperMini's 5 V input is connected (see §9).

---

## 5. Charger: TI BQ24074 (power path)

| Pin | Connection | Value / setting |
|---|---|---|
| IN | VBUS | 1 µF + 10 µF |
| OUT | SYS | 4.7 µF + 10 µF |
| BAT | VBAT | 4.7 µF |
| **ISET** | Resistor to GND | **1.10 kΩ 1 % → ~800 mA** (I = 890 / R **(verify K_ISET)**). 887 Ω gives 1 A |
| **ILIM** | Resistor to GND | **~1.07 kΩ 1 % → ~1.5 A input limit** (I = K_ILIM / R, K_ILIM ≈ 1610 **(verify)**) |
| EN1 / EN2 | Fixed by resistors | **EN2 = high, EN1 = low → input limit set by ILIM (verify truth table)** |
| CE | GND | Charging enabled |
| **TS** | 10 kΩ NTC (B = 3435) on the cell | Charging only within ~0–50 °C. The NTC is taped to the cell |
| TMR | Per datasheet | Default safety timer |
| **PGOOD** | Open-drain → 10 kΩ pull-up to **3V3** → GPIO | Low = USB present |
| **CHG** | Open-drain → 10 kΩ pull-up to **3V3** → GPIO | Low = charging |
| Package | QFN-16 3 × 3 mm | Assembled PCB, or the **Adafruit bq24074 breakout (#4755)** for prototypes |

Termination is at ~10 % of the charge current (~80 mA), so a charge ends at ~97 % full. That is fine and gentler on the cell.
The linear charger dissipates up to ~1 W at 800 mA; it reduces current itself if it gets hot (thermal regulation).

---

## 6. Cell protection: DW01A + FS8205A

| Parameter | Typical value **(verify for the exact part grade)** |
|---|---|
| Over-charge detect | 4.25–4.30 V |
| Over-discharge detect | 2.4 V |
| Over-current trip | ~3 A (set by the FS8205A Rds(on)) |
| Short circuit | Yes, µs response |
| Quiescent current | ~3 µA |
| Parts | DW01A (SOT-23-6), FS8205A (TSSOP-8), 100 Ω + 0.1 µF on VDD, 1–2 kΩ on CS |

Placed between the cell and VBAT, in the cell's negative lead (standard layout). The firmware cut-off at 3.3 V means this
circuit should only ever act as a last resort.

---

## 7. Power latch (SYS → SYS_SW)

```
SYS ──┬──────────────[ AO3401A P-MOSFET ]───────────► SYS_SW
      │                  S        D
      │                    G
      ├──[100k]────────────┤
      │                    │
      │                  D │ 2N7002
      │              G ────┤ S → GND
      │              │
      │              ├──[100k]── GND
      │              ├──|<|── D1 ── node B ──[ button ]── SYS
      │              ├──|<|── D2 ── HOLD (ESP32 GPIO)
      │              └──|<|── D3 ── VBUS
      │
 node B ──[47k]──┬── BTN_SENSE (ESP32 GPIO, max ~3 V)
                 └──[100k]── GND
```

| Part | Value | Notes |
|---|---|---|
| Q1 high-side switch | **AO3401A** P-MOSFET, −30 V, −4 A, SOT-23 | Carries all load current, including the 1.5 A IR bursts |
| Q2 gate driver | **2N7002**, SOT-23 | Gate rated ±20 V, so it tolerates 5 V from VBUS |
| D1–D3 | **BAT54** Schottky (or BAT54A/BAT54C dual) | Diode-OR of button, HOLD and USB |
| Pull-ups/downs | 100 kΩ (Q1 gate), 100 kΩ (Q2 gate) | Default state: **off** |
| Button divider | 47 kΩ / 100 kΩ | BTN_SENSE ≤ 3.0 V at SYS = 4.4 V |

### Truth table

| Button | HOLD | VBUS | SYS_SW |
|---|---|---|---|
| released | low | absent | **off (0 µA)** |
| pressed | x | x | on |
| x | high | x | on |
| x | x | **present** | **on** |

### Sequences

| Event | What happens |
|---|---|
| Power on from battery | Button pressed → SYS_SW on → the ESP32 boots and sets **HOLD high within ~300 ms**; the LED lights, so the user can let go |
| Plug in USB (off) | VBUS forces SYS_SW on → boots → sets HOLD high |
| Unplug USB (on) | HOLD is already high → stays on; the BQ24074 switches SYS to the battery without a gap |
| Power off (battery) | Firmware: warning → save state → HOLD low → off |
| Power off requested on USB | Not possible by design; the app shows "On USB power: stays on" |

---

## 8. Loads

### 3.3 V regulator: TLV75733PDBV

| Parameter | Value |
|---|---|
| Output | 3.3 V, 1 A |
| Dropout | ~0.2 V at the ~350 mA Wi-Fi peaks **(verify)** → regulates down to SYS_SW ≈ 3.5 V |
| Quiescent | ~25 µA (only when on) |
| Caps | 1 µF in, **10 µF + 100 nF out at the SuperMini 3V3 pin** |
| Alternative | TPS63802 buck-boost: uses the battery down to 2.5 V, more parts. Not needed with a 3.3 V firmware cut-off |

### IR LED driver

| Part | Value |
|---|---|
| LEDs | 5 × Vishay TSAL6400, 940 nm, ±25° |
| Switch | AO3400A N-MOSFET, gate via 100 Ω from the IR GPIO, 100 kΩ gate pull-down |
| Per-LED resistor | **8.2 Ω, 1206, ≥ 0.25 W**: ~340 mA at 4.4 V (USB), ~300 mA at 4.2 V, ~240 mA at 3.6 V |
| Bulk capacitor | **1000 µF, 6.3–10 V, low ESR**, plus 10 µF ceramic, next to the LEDs on SYS_SW |
| Carrier | 38 kHz, **33 % duty** (firmware setting) |
| Peak current | ~1.5 A for the 5 LEDs |

The LED return current goes back to the capacitor and battery on its own trace or ground area, **not under the ESP32**.

### Status LED

WS2812B on **SYS_SW** (3.5–4.4 V reads 3.3 V data reliably), 330 Ω in series with the data line, 100 nF at the LED.

### Battery sense

**2 × 1 MΩ divider on VBAT** (not SYS, which sits at ~4.4 V on USB), 100 nF at the ADC pin. Draws ~2 µA, even when off.
Read with the ESP32's calibrated ADC, averaged over 16 samples, ideally when no IR is being sent.

---

## 9. ESP32-C3 SuperMini pin map (proposed)

| GPIO | Function | Notes |
|---|---|---|
| GPIO0 | **VBAT_SENSE** (ADC1_CH0) | ADC1, usable with Wi-Fi on |
| GPIO1 | **BTN_SENSE** | Input, no pull (external divider) |
| GPIO3 | **HOLD** | Output, set high first thing at boot. Not a strapping pin |
| GPIO4 | **IR_TX** | RMT TX → AO3400A gate |
| GPIO5 | **PGOOD** (USB present) | Input, low = USB |
| GPIO6 | **CHG** (charging) | Input, low = charging |
| GPIO7 | IR_RX (future) | RMT RX |
| GPIO10 | **WS2812B data** | RMT TX (second TX channel) |
| GPIO2, 8, 9 | Avoid | Strapping pins (GPIO8 also drives the SuperMini's onboard LED, GPIO9 is BOOT) |
| GPIO18, 19 | Not available | USB D− / D+ (flashing, logs) |
| GPIO20, 21 | Spare | UART0 |

Power: **SYS_SW → LDO → SuperMini 3V3 pin.** Leave the SuperMini's **5 V pin unconnected**, so its own regulator only runs
when its USB port is used for flashing. While flashing that way, keep the puck's battery and USB-C disconnected, so two
supplies never drive the 3V3 rail at once.

---

## 10. Firmware behaviour

| Feature | Behaviour |
|---|---|
| Boot | Set HOLD high before anything else (in `app_main`, or earlier with a bootloader hook if ~300 ms is too long to hold the button) |
| USB present (PGOOD low) | Auto-off disabled, top bar shows "USB" / "Charging" (CHG) |
| Idle auto-off (battery) | Off / 2 / 5 / **15** min setting. Reset by any web request, button press or schedule run |
| Keepalive | The web app polls only while the tab is visible and focused, so an open, active tab keeps it on |
| Power-off | "Turning off in 30 s" in the app and on the LED (fading) → save state → HOLD low |
| Battery | % from a Li-ion curve, warning at 3.4 V, forced off at 3.3 V (checked every 10 s and before each IR send) |
| Button | Short = extend session; hold 5 s = forget Wi-Fi (setup network); hold 15 s = factory reset (remotes kept) |
| Status LED | Blue = connecting · **green = web app ready** · amber blink = setup network · white flash = IR sent · slow pulse = charging · red = low battery · fade = turning off |
| Timers | Schedules and sleep timers only run while on; use the AC's own timer command when the protocol has one |

---

## 11. Power budget (estimates)

| State | Current | Notes |
|---|---|---|
| Off (battery) | **~5 µA** | Protection ~3 µA + divider ~2 µA → years of standby |
| On, Wi-Fi idle (modem sleep) | ~25–40 mA | ESP32-C3 + LDO + LED |
| On, Wi-Fi active | ~80–100 mA average, ~350 mA peaks | — |
| IR send | ~1.5 A peak bursts × 33 % carrier duty, < 100 ms per command | From the 1000 µF capacitor + cell |

Runtime on 1600 mAh: **~16–40 h on** (depending on Wi-Fi activity), so weeks to months of 5-minute sessions per charge.

---

## 12. Bill of materials (power section)

| Qty | Part | Package |
|---|---|---|
| 1 | Vapcell H16 INR18350 1600 mAh + 18350 holder | — |
| 1 | 10 kΩ NTC thermistor, B = 3435 | 0603 or leaded |
| 1 | USB-C receptacle (6-pin power-only) | SMD |
| 2 | 5.1 kΩ 1 % (CC) | 0603 |
| 1 | SMF5.0A TVS | SOD-123F |
| 1 | Polyfuse 1.5 A hold | 1206 |
| 1 | **TI BQ24074RGTR** | QFN-16 |
| 1 | 1.10 kΩ 1 % (ISET), 1.07 kΩ 1 % (ILIM) | 0603 |
| 1 | **DW01A** + **FS8205A** | SOT-23-6, TSSOP-8 |
| 1 | **AO3401A** P-MOSFET | SOT-23 |
| 1 | **2N7002** N-MOSFET | SOT-23 |
| 3 | **BAT54** Schottky | SOD-323 |
| 1 | **TLV75733PDBV** LDO | SOT-23-5 |
| 1 | AO3400A N-MOSFET (IR driver) | SOT-23 |
| 5 | 8.2 Ω, ≥ 0.25 W (LED resistors) | 1206 |
| 1 | 1000 µF 10 V low-ESR electrolytic | Ø 8–10 mm radial |
| 1 | WS2812B | 5050 |
| 1 | 6 × 6 mm tactile switch | THT/SMD |
| — | Resistors 1 MΩ × 2, 100 kΩ × 4, 47 kΩ, 10 kΩ × 2, 330 Ω, 100 Ω; capacitors 10 µF × 4, 4.7 µF × 2, 1 µF × 2, 100 nF × 4 | 0603 |

---

## 13. Verification plan

- [ ] Check every **(verify)** value against the current TI and DW01A/FS8205A datasheets
- [ ] Prototype with the Adafruit bq24074 breakout + hand-wired latch on perfboard
- [ ] Measure off current on battery (target < 10 µA)
- [ ] Plug/unplug USB 50× while sending IR: no resets
- [ ] Charge from 3.3 V to full: time, cell temperature (< 45 °C inside the closed enclosure), termination
- [ ] IR burst test: SYS_SW and 3V3 droop on a scope (3V3 must stay > 3.0 V)
- [ ] Hold-time test: shortest button press that reliably powers on
- [ ] Battery % curve calibration against a real discharge
