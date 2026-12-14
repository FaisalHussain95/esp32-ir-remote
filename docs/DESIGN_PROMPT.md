# Design brief: "IR Remote", a phone web app for a Wi-Fi infrared remote

## What it is
A small box (ESP32-S3 with an IR LED) sits in a room and replaces every infrared remote in the house: air conditioners of any brand, TVs, set-top boxes, soundbars, fans, LED strips. The box hosts its own web app. People open it on their phone at `http://ir-remote.local` (or `192.168.4.1` during first setup) and use it as a universal remote. There's no cloud and no account. It works on the local Wi-Fi only.

Users: a tech-savvy owner who sets things up, plus other household members (including non-technical people, all ages) who just want to turn the AC on and change the TV channel. The country is Pakistan (hot climate, the AC is the main use case) but the UI is English.

## Design goals
1. **Feels like a real remote, not an admin panel.** Big, thumb-friendly controls with instant feedback (pressed state, a short "sent" pulse).
2. **The AC comes first.** Opening the app shows the AC(s). Power, temperature and mode should take one tap each.
3. **Easy for anyone.** Advanced options (protocols, hex codes, raw timings) are hidden behind "Advanced" or the owner-only Settings area.
4. **Light and fast.** It's built with Preact and served from a microcontroller: no images, no web fonts (system font stack only), inline SVG icons only (a small set, single-stroke style), and CSS variables for theming. The whole app should stay under ~40 KB gzipped, so favour CSS over decorative assets.
5. **Dark and light themes** following `prefers-color-scheme`. Dark is the primary look (people use it at night in bed).
6. **Mobile first** (360–430 px wide). It should still look good on a tablet mounted on a wall (landscape, 2–3 columns).
7. **Accessible:** 44 px minimum touch targets, WCAG AA contrast, labels on icon buttons, and nothing that relies on colour alone (cool/heat use an icon as well as a colour).

## Navigation
Bottom tab bar with 4 tabs: **Climate**, **Remotes**, **Schedules**, **Settings**. A 5th tab, **Learn**, appears only when the hardware has an IR receiver (hidden by default). The top bar shows the device's friendly name, a small connection dot (online / reconnecting) and the clock.

## Screens & components

### 1. Climate (home)
- One **AC card** per air conditioner (up to 8, e.g. "Living room", "Bedroom"). Swipe or scroll between them; on a tablet they sit side by side.
- The card contains:
  - a big **power button**,
  - a **large temperature display** (e.g. 24°C) with big − / + buttons (range 16–31, sometimes 0.5° steps),
  - **mode** as a segmented control with icons: Auto, Cool ❄, Heat ☀, Dry 💧, Fan,
  - **fan speed**: Auto, Min, Low, Medium, High, Max,
  - **swing**: vertical (Off/Auto/Highest…Lowest) and horizontal (Off/Auto/Left…Right/Wide),
  - a row of small toggle chips: Turbo, Quiet, Eco, Light, Filter, Clean, Beep,
  - a **sleep timer** ("Turn off in 30 min / 1 h / 2 h / custom", with a countdown when active),
  - a discreet "Resend" action ("the AC didn't hear it").
- When power is off, show the card in a muted state but keep the controls visible.
- Subtle mode-based accent: a cool blue tint in Cool and a warm orange in Heat.
- **Add/Edit AC** sheet: name, brand picker (searchable list of about 100 brands, e.g. "Dawlance → TCL112AC"), optional model, and "Advanced: pick protocol manually".
- **"Find my AC" wizard** (a key moment, make it friendly): "Point the box at your AC" → it sends a power-on signal for brand protocol N of 66 → big buttons **"It beeped / turned on!"** and **"Nothing, try next"** → progress bar → success screen "Found it: TCL112AC" → Save. It also needs a cancel option and an empty state.

### 2. Remotes
- A list or grid of **devices** (Living room TV, Soundbar, Fan, LED strip…), each with an auto-picked icon by category.
- **Device remote view**: when the standard button names exist, lay them out like a real TV remote: Power (red) at the top; Volume ± and Channel ± as two vertical rockers; Mute, Input, Home, Back, Menu; a circular **D-pad** with a central OK; a digit keypad 0–9 (collapsible). Other custom buttons go in a grid below. Tapping sends the code; long-press or an "Edit" mode lets you rename, reorder or delete.
- **Add device** flow (bottom sheet with a choice of method):
  1. **From presets**: category → brand → model list, each with a confidence badge (Verified / Likely / Experimental), plus a **"Test Power"** button before saving.
  2. **Import file**: upload a Flipper Zero `.ir` file, then show a per-button import result (✓ / ✗).
  3. **Enter a code** (Advanced): protocol dropdown, hex value, bits, repeat.
  4. **Pronto hex / raw timings** (Advanced): a textarea with validation.
- **Empty state**: an illustration made with CSS/SVG shapes only, plus "Add your TV in 30 seconds".

### 3. Schedules
- A list of rules like "Weekdays 23:00 → Bedroom AC off" or "Every day 14:00 → Living room AC on, Cool 24°, Auto fan" or "Sat 09:00 → send TV Power", each with an enable switch.
- Editor: time picker, weekday chips (S M T W T F S), action picker (AC off / AC on with settings / press a remote button).
- A warning banner when the device clock isn't synced yet.

### 4. Settings (owner area)
Grouped list with sections:
- **Wi-Fi**: current network and signal strength bars; scan list with lock icons; connect; forget.
- **Device**: name, friendly name, time zone (presets: Pakistan PKT, Paris…).
- **Security**: optional web password.
- **Backup & restore**: download/upload the code library.
- **Firmware**: current version, "Upload update (.ota.bin)" with a progress bar, then a "Restarting…" overlay that reconnects automatically.
- **System**: IP, uptime, memory, storage meter (e.g. "212 / 1000 codes · 1.2 MB of 9.9 MB"), Restart, and Factory reset (a destructive confirmation with a "keep my remotes" checkbox).

### 5. First-time setup (captive portal)
When a phone joins the box's own Wi-Fi network "ir-remote-XXXX", a 3-step welcome appears: Welcome → choose your home Wi-Fi network (scan list + password) → "Connecting… then open http://ir-remote.local". It needs to be very clear, because this is where non-experts get lost.

### Global patterns
- **Toasts** for success and errors ("Sent", "Couldn't reach the remote box").
- An offline/reconnecting banner.
- Skeleton loading states.
- Confirmation dialogs for destructive actions.
- Haptic-feeling press animation (scale 0.96 plus a quick glow).

## Deliverables I want
1. A **design system**: colour tokens (dark and light) as CSS variables, type scale (system fonts), spacing, radii, elevation, button/chip/segmented-control/switch/slider/sheet/toast/dialog styles, and an icon set list (≈30 icons).
2. **High-fidelity mobile mockups** of: Climate (AC on in Cool, AC off, Heat), Find my AC wizard (3 steps), Remotes list, TV remote view, Add device sheet (presets with confidence badges), Flipper import result, Schedules list + editor, Settings, Firmware update progress, First-time Wi-Fi setup (3 steps), empty states, plus one tablet landscape layout of Climate.
3. Interaction notes for the press feedback, the wizard, and polling/refresh (state refreshes every 3 s).
4. If possible, the design system and key screens as **Preact (JSX) components with plain CSS** using the tokens. No UI library, no Tailwind, no external fonts or images, so they can drop straight into the project.

## Tone
Calm, modern and friendly, like a premium smart-home app but lightweight. Copy should be short and human ("Your AC is off", "Sent ✓", "Nothing happened? Try the next one").
