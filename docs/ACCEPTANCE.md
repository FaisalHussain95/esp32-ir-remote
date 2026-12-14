# Acceptance criteria

The product owner writes and maintains this document. Each user story has numbered acceptance criteria (AC-x.y). A
release is acceptable when every criterion marked **[must]** passes the manual checklist at the end. **[should]** items
may ship as known issues if they are listed in the release notes.

Personas:
- **Owner**: technical. Flashes the device, sets it up, adds devices.
- **Household member**: non-technical. Uses the phone UI only.

Reference hardware: ESP32-S3-N16R8, IR LED driven through a 2N2222A on GPIO4. Reference AC: **Dawlance Mega T3
inverter (TCL112AC)**.

---

## 1. First-time flashing

**US-1.1** As the owner, I want to flash the device from my **Android phone** so that I don't need a computer.

- AC-1.1.1 [must] Every release has `ir-remote-esp32s3-<ver>.factory.bin`. Written with ESPFlash at address `0x0`
  with "erase" enabled, it boots to a working device (setup hotspot visible within 30 s).
- AC-1.1.2 [must] The README documents the ESPFlash steps: OTG cable, address 0x0, erase first, disable high-speed
  mode if flashing fails, and the BOOT/RESET sequence if the board isn't detected.
- AC-1.1.3 [should] Flashing works through the board's native USB port and through its USB-UART port.

**US-1.2** As the owner, I want to flash from **Chrome on a computer** with one click.

- AC-1.2.1 [must] The GitHub Pages installer (ESP Web Tools) flashes the latest `main` build with *Install*.
- AC-1.2.2 [must] After flashing, the installer offers *Connect to Wi-Fi* (Improv Serial), and the device joins the
  chosen network without using the hotspot.
- AC-1.2.3 [should] After Improv setup, the installer shows a *Visit device* link that opens the web UI.

---

## 2. Wi-Fi setup

**US-2.1** As the owner, I want a **setup hotspot with a captive portal** so that I can enter my Wi-Fi from the phone.

- AC-2.1.1 [must] With no saved credentials, the device starts an open AP `ir-remote-XXXX` (XXXX = last 2 MAC bytes in
  hex).
- AC-2.1.2 [must] Joining the AP opens the captive portal automatically on Android (and iOS), or the UI is reachable at
  `http://192.168.4.1`.
- AC-2.1.3 [must] The portal lists nearby networks (scan), accepts SSID + password (or a hidden SSID typed by hand),
  and the device connects within 30 s.
- AC-2.1.4 [must] After connecting, the UI is reachable at `http://ir-remote.local` (mDNS) and at its IP address. The
  setup page shows the new IP before the AP closes.
- AC-2.1.5 [must] The AP turns off automatically once the device is connected and no client is using the AP.
- AC-2.1.6 [must] If the saved network is unreachable for several attempts (router off, password changed), the AP
  comes back, while the device keeps retrying the saved network in the background.
- AC-2.1.7 [must] *Settings → Forget Wi-Fi* clears the credentials and returns the device to setup mode.

**US-2.2** As the owner, I want to set up Wi-Fi via **Improv** (USB) when using the browser installer.

- AC-2.2.1 [must] Improv Serial provisioning stores the credentials and reports the device URL back to the installer.

---

## 3. AC control

**US-3.1** As a household member, I want to **turn the AC on/off and set mode, temperature and fan** from my phone.

- AC-3.1.1 [must] The default unit "Living room AC" (TCL112AC) controls the Dawlance Mega T3: power on/off, cool/heat/
  dry/fan/auto, 16-31 °C, fan auto/low/medium/high, and vertical swing. Each change is accepted with the AC's beep.
- AC-3.1.2 [must] Each tap sends the full state, and the UI shows the state the device believes the AC is in.
- AC-3.1.3 [must] The UI hides or disables controls the protocol does not support (as far as the API reports them),
  or ignoring them does no harm.
- AC-3.1.4 [must] The state survives a device reboot (NVS), and *Resend* sends the current state again.
- AC-3.1.5 [should] Latency from tap to IR emission is under 300 ms on a normal home Wi-Fi.

**US-3.2** As the owner, I want **several ACs** (different rooms and brands).

- AC-3.2.1 [must] I can add up to 8 units, each with a name, a protocol and an optional model. I can rename, change
  brand and remove them.
- AC-3.2.2 [must] Each unit keeps its own state. Changing one unit's state does not change the others.

**US-3.3** As the owner, I want to pick my AC **by brand**.

- AC-3.3.1 [must] The brand picker lists every `ac_brands` entry from `presets.json` (searchable). Dawlance is first.
- AC-3.3.2 [must] Selecting a brand fills in the protocol and model. Entries with notes (e.g. "unverified") show that
  note.
- AC-3.3.3 [must] An *Advanced* option lets me choose any AC protocol from `/api/protocols` and any model from
  `/api/ac/models`.

**US-3.4** As the owner, I want a **Find my AC wizard** for when I don't know which protocol my AC uses.

- AC-3.4.1 [must] The wizard steps through every AC-capable protocol (common protocols first: TCL112AC, GREE, COOLIX,
  MIDEA, HAIER_AC_YRW02, ...). For each one it sends "power on, cool, 24 °C" once (`/api/ac/try`, nothing saved) and
  asks *Did the AC respond?* with Yes / No (next) / Back / Retry.
- AC-3.4.2 [must] For protocols that have named models, the wizard also tries those models.
- AC-3.4.3 [must] On *Yes*, the wizard offers a second check (e.g. "power off"), then saves the protocol/model to a new
  or existing unit.
- AC-3.4.4 [should] The wizard shows its progress (e.g. "7 / 66").

**US-3.5** As a household member, I want a **sleep timer** so that the AC turns off after I fall asleep.

- AC-3.5.1 [must] I can set an off timer of 15 min to 12 h (or a custom value) per unit. The UI shows the remaining
  time, and I can cancel it.
- AC-3.5.2 [must] When the timer ends, the AC receives "power off" and the UI shows it as off.
- AC-3.5.3 [should] The timer survives a page reload. It does not have to survive a device reboot (documented).

**US-3.6** As the owner, I want **schedules** (e.g. AC off at 6:30 on weekdays).

- AC-3.6.1 [must] Up to 16 schedules, each with enabled, time, weekdays, an action (AC off / AC on with mode, temp
  and fan / send a saved button) and a target unit.
- AC-3.6.2 [must] Schedules run at the right local time once the time zone is set (SNTP). They do not run before time
  is synced.
- AC-3.6.3 [must] Schedules persist across reboots and OTA.

---

## 4. TV and other devices

**US-4.1** As the owner, I want to add my TV from a **preset** in one tap.

- AC-4.1.1 [must] The preset list shows category, brand, model description and confidence (high/medium/low).
- AC-4.1.2 [must] Adding a preset creates one saved button per preset button, under a device name I can edit
  (default "<Brand> TV").
- AC-4.1.3 [must] High-confidence presets: Power, Vol±, Mute and Ch± work on a matching TV. The reference test TVs are
  a Samsung (2008+) and an LG.
- AC-4.1.4 [should] Before adding, the UI offers *Test power*.

**US-4.2** As the owner, I want to add **manual codes** (protocol + hex value).

- AC-4.2.1 [must] I can choose a protocol from `/api/protocols` (non-AC, value-based), enter a hex value, bits
  (defaulting to the protocol's default) and repeat. I can test before saving.
- AC-4.2.2 [must] Values up to 64 bits are preserved exactly (sent as hex strings).

**US-4.3** As the owner, I want to paste a **Pronto hex** code.

- AC-4.3.1 [must] A valid learned Pronto code (`0000 FFFF ...`) is converted to raw timings and carrier in the browser,
  and saved as a raw code. The device sends it at the correct carrier.
- AC-4.3.2 [must] An invalid Pronto string shows a clear error and saves nothing.

**US-4.4** As the owner, I want to import a **Flipper Zero `.ir` file** (e.g. from Flipper-IRDB).

- AC-4.4.1 [must] Selecting a `.ir` file shows all its buttons. I can import all buttons or a subset into a device
  name.
- AC-4.4.2 [must] `type: parsed` signals with protocols NEC, NECext, Samsung32, SIRC, SIRC15, SIRC20, RC5, RC5X and
  RC6 are converted to library codes. `type: raw` signals are stored as raw with their frequency.
- AC-4.4.3 [must] Unsupported entries are skipped and listed, and the rest still import.
- AC-4.4.4 [must] A Flipper-IRDB Samsung or LG TV file produces a working Power button.

**US-4.5** As a household member, I want a **simple button grid** per device.

- AC-4.5.1 [must] Devices are grouped, with buttons in a predictable layout (Power first, then volume, channel,
  navigation, digits). Every button press gives visible feedback (sent / error).
- AC-4.5.2 [should] I can rename, reorder (or at least rename) and delete buttons, and delete a whole device.

**US-4.6** As the owner, I want **backup and restore**.

- AC-4.6.1 [must] *Export* downloads all saved codes (including raw timings) as JSON.
- AC-4.6.2 [must] *Import* of that file on a freshly flashed device recreates all codes with identical behaviour.
- AC-4.6.3 [should] AC units and schedules are included in the backup, or the UI says that they are not.

---

## 5. OTA from the phone

**US-5.1** As the owner, I want to **update firmware from my phone** without cables.

- AC-5.1.1 [must] *Settings → Firmware update* accepts an `.ota.bin` file, shows upload progress, and the device
  reboots into the new version. The version shown in Settings changes.
- AC-5.1.2 [must] A `.factory.bin` (or any non-app image) is rejected with a clear message, and the device keeps
  running.
- AC-5.1.3 [must] Settings, Wi-Fi, ACs, codes and schedules are preserved across OTA.
- AC-5.1.4 [must] An interrupted upload (Wi-Fi drop) leaves the device running the old firmware.

---

## 6. Security

**US-6.1** As the owner, I want an **optional password** so that guests on my Wi-Fi can't control the devices.

- AC-6.1.1 [must] With no password set, the UI and API are open (default, for easy setup).
- AC-6.1.2 [must] After setting a user + password, every `/api/*` request, `/` and OTA require HTTP basic auth.
  Wrong credentials get 401.
- AC-6.1.3 [must] The password is never returned by any API (`/api/state` shows only `auth: true` and the user name).
- AC-6.1.4 [must] Clearing the password (empty) disables auth. A factory reset also clears it.
- AC-6.1.5 [should] The setup AP portal is available only when the device is not connected to Wi-Fi (or in its
  first-setup window), so the open AP can't be used to take over a configured device.

---

## 7. Reliability

**US-7.1** As the owner, I want a **bad firmware update to roll back automatically**.

- AC-7.1.1 [must] App rollback is enabled. A new image is marked valid only after it has booted, started Wi-Fi/HTTP
  and IR successfully. An image that crashes or reboots before that point is rolled back by the bootloader on the
  next boot.
- AC-7.1.2 [must] The device recovers without user action after a power cut during normal operation (no corrupted
  settings, codes or filesystem).
- AC-7.1.3 [must] 24 h soak test: UI responsive, heap stable (within 10 % of the value after boot), no unexpected
  reboots (`uptime_s` keeps growing).
- AC-7.1.4 [should] A watchdog reboots the device if the IR worker or HTTP server hangs.

---

## 8. CI and releases

**US-8.1** As the owner, I want **every merge to main to produce a release** that I can flash.

- AC-8.1.1 [must] Pull requests build the firmware. A failing build blocks the merge (required status check).
- AC-8.1.2 [must] Every push to `main` creates a GitHub Release named `v<version.txt>.<run_number>`, with
  `ir-remote-esp32s3-<ver>.factory.bin` and `ir-remote-esp32s3-<ver>.ota.bin` attached.
- AC-8.1.3 [must] Pushing a `v*` tag creates a release for that tag with the same assets.
- AC-8.1.4 [must] The build fetches IRremoteESP8266 through `tools/fetch_deps.sh` (pinned commit). The library is
  never committed.
- AC-8.1.5 [must] The GitHub Pages installer serves the latest `main` build and supports Improv.
- AC-8.1.6 [should] Release notes list the commits since the previous release.

---

## Manual test checklist

Run on real hardware before tagging a release. Record the version, date, tester and pass/fail.

### A. Flash and setup
- [ ] A1 Erase + flash the factory bin at 0x0 with **ESPFlash** (Android). The device boots and `ir-remote-XXXX`
      appears.
- [ ] A2 Flash via the **GitHub Pages installer** in Chrome, then Improv Wi-Fi setup. The device joins and *Visit
      device* works.
- [ ] A3 Join the setup AP from Android: the captive portal opens. Select the network and enter the password: the
      device connects, the new IP is shown, and the AP disappears within a few minutes.
- [ ] A4 `http://ir-remote.local` opens on a laptop. The IP address works on the phone.
- [ ] A5 Turn the router off for 5 minutes: the setup AP reappears. Turn the router on: the device reconnects by
      itself.
- [ ] A6 *Forget Wi-Fi*: the device returns to setup mode.

### B. Hardware
- [ ] B1 Phone camera shows the IR LED flashing when any button is sent.
- [ ] B2 The Dawlance AC responds from 5 m, line of sight.

### C. AC
- [ ] C1 Dawlance (TCL112AC): power on, cool 24 °C, fan high, swing on, power off, each confirmed by a beep and the
      correct display.
- [ ] C2 Heat, dry, fan and auto modes. Temperature 16 and 31 °C (limits).
- [ ] C3 Add a second unit with another brand (e.g. Gree). States are independent. Remove it.
- [ ] C4 Find my AC: start the wizard, answer *No* a few times, then *Yes* on TCL112AC. The unit is saved, and the
      confirmation command works.
- [ ] C5 Brand picker: search "Haier", "Daikin", "Dawlance". The entries and notes are shown.
- [ ] C6 Sleep timer of 1 min: the AC turns off and the UI updates. Set and cancel a timer.
- [ ] C7 Schedule "AC on cool 26 °C" 2 minutes ahead (correct TZ): it fires. Schedule "AC off": it fires. A disabled
      schedule does not fire.
- [ ] C8 Reboot the device: units, states and schedules are still there.

### D. TV and devices
- [ ] D1 Add the Samsung TV preset: Power, Vol±, Mute, Ch±, Source and arrows work on a Samsung TV.
- [ ] D2 Add the LG TV preset: same on an LG TV.
- [ ] D3 Manual code `NEC 0x20DF10EF 32`: test without saving toggles the LG TV, then save it.
- [ ] D4 Paste a Pronto code for a known device: it works. An invalid Pronto string shows an error.
- [ ] D5 Import a Flipper-IRDB `.ir` (parsed TV file + one file with `type: raw`). All buttons are listed, imported,
      and Power works.
- [ ] D6 Rename a button, delete a button, delete a device.
- [ ] D7 Export the backup, factory reset (without keeping codes), import the backup: the codes are restored and
      work.

### E. OTA and reliability
- [ ] E1 OTA with the next `.ota.bin` from the phone: progress is shown, the version changes, and all data is kept.
- [ ] E2 OTA with a `.factory.bin`: rejected, and the device still works.
- [ ] E3 Pull Wi-Fi/power during an OTA upload: the old firmware still runs.
- [ ] E4 Rollback: flash a test build that crashes at startup via OTA. The device returns to the previous version
      automatically.
- [ ] E5 Power-cycle 10 times while idle: no data loss, and the device boots each time.
- [ ] E6 24 h soak: heap stable, no reboots.

### F. Security
- [ ] F1 Set a password: the UI and `curl /api/state` without auth get 401, and with auth get 200.
- [ ] F2 `/api/state` doesn't contain the password.
- [ ] F3 Clear the password: open access again.

### G. CI
- [ ] G1 Open a PR: the build check runs and is green.
- [ ] G2 Merge: release `v<version>.<run>` appears with the factory and ota bins.
- [ ] G3 The Pages installer shows the new version.
