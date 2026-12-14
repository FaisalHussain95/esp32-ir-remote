# Enclosure brief: "IR Remote" puck (3D-printed)

## What it is
A small, lightweight puck that sits on a shelf or table, or mounts on a wall. It's a Wi-Fi universal IR remote:
an ESP32-S3 board fires 5 infrared LEDs to control ACs and TVs anywhere in the room. It must work in
**any orientation**: 4 LEDs around the rim plus 1 pointing at the ceiling, so IR also bounces off walls
and the ceiling. It runs on a LiPo battery and is charged over USB-C.

Please design it **parametric** (Fusion 360, Onshape or OpenSCAD) so I can swap the board or battery size.

## Deliverables
1. A parametric source file, with all key dimensions as named parameters (list below).
2. STEP files of each part.
3. STL files ready to print, oriented for printing **without supports**.
4. A short assembly note and an exploded-view image.
5. A print-settings note (PETG).

## Overall form
- **Shape:** round puck (or rounded square, designer's choice). Target **Ø 70–80 mm × 28–35 mm high**. Smaller is better.
- **Weight:** target **≤ 70 g** with electronics and battery; the printed parts ideally ≤ 30 g.
- **Two main parts:** **base** (holds the electronics and battery) and **top shell** (holds the LEDs). They join with
  **M2 screws into heat-set inserts** (preferred) or a sturdy snap-fit. Opening it must not need tools beyond a small screwdriver.
- **Look:** calm and modern, soft fillets (≥ 2 mm), no sharp edges. Fine to show the LED tips as a design feature.
- **Underside:** 4 recesses for Ø 8–10 mm rubber feet, plus a **keyhole slot** or two screw slots for wall mounting
  (top LED then points into the room). An optional magnet pocket (Ø 10 × 3 mm) for a magnetic wall plate.

## Parts to fit (parameters, with defaults)

| Part | Default size | Notes |
|---|---|---|
| **Board**: Seeed XIAO ESP32-S3 Plus | 21 × 17.8 × ~3.5 mm (+ USB-C plug overhang) | Cradle with locating ribs. **USB-C opening** in the side wall, flush with the connector, sized for a standard USB-C cable overmold (≈ 12 × 7 mm). **Alt variant**: ESP32-S3-DevKitC-1 board (≈ 69 × 26 × 12 mm incl. headers), as a parameter switch |
| **IR LEDs**: 5 × Vishay TSAL6400, 5 mm (T-1¾) | Body Ø 5.0 mm, flange Ø 5.8 mm, body length 8.7 mm | **4 on the rim at 90° to each other, each tilted 15° upward**; **1 on top, pointing straight up**. Holes Ø 5.1–5.2 mm so the domes poke through **flush to 1 mm proud**, with an internal shoulder for the flange so they can't be pushed in. A small slot behind each for the 2 leads |
| **Top LED window** (option) | Ø 12–15 mm, 1.0 mm thick | Alternative to a through-hole on top: a recess for a **1 mm clear PETG disc** (printed separately) with the LED tip touching it from inside |
| **Status LED**: WS2812B (5050) on a tiny PCB, or the board's onboard LED | 5 × 5 mm (+ PCB ~10 × 10 mm) | Needs a **light pipe or light window** visible from the front and top: e.g. a Ø 3 mm hole + printed clear light-pipe, or a 1 mm-thin clear section. Should read as a small glowing dot |
| **Button**: 6 × 6 mm tactile switch (5–7 mm height) | 6 × 6 mm | Pressed through a **flexure button** printed into the shell (living-hinge cantilever) or a separate printed plunger; easy to find by touch, not pressed by accident when the puck is set down |
| **LiPo battery** 1S | Default **50 × 34 × 6 mm** (≈ 1000–1200 mAh "503450"); parameters for 60 × 34 × 6 and 40 × 30 × 5 | Pocket with ~0.5 mm clearance per side and a soft retention rib or a strap slot; **no sharp edges** touching the cell; keep it away from the USB-C area; the wire exit goes toward the board |
| **Capacitor** 1000 µF 6.3–10 V radial | Ø 10 × 13 mm (parameter) | Close to the LED driver; clip or pocket |
| **LED driver board**: small perfboard (AO3400A MOSFET, 5 resistors) | ≈ 20 × 30 × 6 mm | Mounting with 2 × M2 screws or slide-in rails |
| **Power switch module** (optional): Pololu Mini Pushbutton Power Switch LV #2808 | ≈ 15 × 10 × 3 mm (please verify) | Optional pocket; its button is the same tactile button above |
| **IR receiver** (optional, future): VS1838B / TSOP38238 | Head ≈ 6 × 7 × 4 mm (lens Ø ~4 mm) | A front-facing Ø 5 mm window near the status LED; can be a knock-out or a blanking plug |

## Internal layout guidance
- **LED wiring:** the LEDs on the rim connect to the driver board with short wires. Leave a **wire channel** around the inside of
  the top shell, and about 4 mm of free space behind each LED for bent leads and solder joints.
- **Weight:** put the heaviest part (the battery) **low and central** so the puck doesn't tip.
- **Antenna:** keep **≥ 5 mm clearance** around the ESP32's antenna end (the board end opposite USB-C). **No metal** (screws,
  magnets, inserts) within ~10 mm of it.
- **Clearances:** 0.3 mm on press fits; 0.5 mm general clearance; walls 1.6–2.0 mm (4–5 perimeters of a 0.4 mm nozzle).

## Material & printing
- **Body:** **PETG** in any colour; it tolerates heat near a sunny window better than PLA. Avoid fully black filament around LED
  holes, because carbon black blocks IR. That doesn't matter where the LEDs go through holes.
- **Clear parts** (the top window disc and the status-LED light pipe): **natural/clear PETG**, printed at 100 % infill, slow, 1.0 mm thick max.
- **Settings:** 0.4 mm nozzle, 0.2 mm layers, no supports, flat bottom on the bed, chamfer bed-facing edges (0.4 mm) to hide elephant's foot.
- **Heat-set inserts:** M2 × 3 mm (outer Ø ~3.2 mm), bosses Ø 6 mm.

## Parameters to expose
`board_variant (xiao|devkitc)`, `body_diameter`, `body_height`, `wall`, `led_count_rim (4)`, `led_tilt_deg (15)`,
`led_hole_d (5.15)`, `led_protrusion (0–1 mm)`, `top_led_mode (hole|window)`, `battery_l/w/h`, `cap_d/h`,
`driver_board_l/w/h`, `has_power_switch`, `has_ir_receiver`, `mount (feet|keyhole|magnet)`, `fit_clearance`.

## Nice to have
- A printable **wall plate** that the puck clicks onto (twist-lock), with the IR window facing the room.
- A **desk stand** variant that tilts the puck 20° toward the room.
- Small embossed icons beside the button (power) and the status LED. Keep any text subtle.
