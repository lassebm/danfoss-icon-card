# Danfoss Icon Card

A **Home Assistant dashboard card for a Danfoss Icon floor-heating system**. It shows the whole
system in one place — every room's temperature, setpoint, preset and heating state — and flags
faults and low batteries when there are any.

It is the companion card for **[danfoss-icon](https://github.com/lassebm/danfoss-icon)**, the
ESPHome component that connects the Icon controller to Home Assistant without the Danfoss cloud.
The card only reads and controls the entities that component creates; it does not talk to the
controller itself.

<table>
  <tr>
    <th>One controller</th>
    <th>Faults and low battery</th>
  </tr>
  <tr>
    <td valign="top"><img src="images/card.png" alt="The card showing four rooms and the controller's outputs"></td>
    <td valign="top"><img src="images/card-faults.png" alt="A controller fault, a room fault and a low battery"></td>
  </tr>
  <tr>
    <th>Secondary controllers</th>
    <th>Compact layout, dark theme</th>
  </tr>
  <tr>
    <td valign="top"><img src="images/card-multi.png" alt="One row of outputs per controller"></td>
    <td valign="top"><img src="images/card-compact.png" alt="The compact layout in a dark theme, with two controllers"></td>
  </tr>
  <tr>
    <th>The last 24 hours</th>
    <th>A room's bar opened into its graph</th>
  </tr>
  <tr>
    <td valign="top"><img src="images/card-history.png" alt="A bar under each room, marking when it heated over the last 24 hours"></td>
    <td valign="top"><img src="images/card-graph.png" alt="Two rooms opened: the temperature and setpoint drawn over the heating periods"></td>
  </tr>
</table>

## Features

- **One row per room** — current temperature, setpoint with − / + buttons, and an icon that lights
  up while the room is calling for heat
- **Presets** — Home / Away / Sleep and on/off per room, plus the controller's **All Rooms Mode** in
  the header
- **Problems only when there are any** — low battery, room faults (thermostat missing, floor sensor
  short or disconnected, a failing actuator output), controller faults, and a lost link to the
  controller
- **Floor-heating aware** — shows the floor temperature next to the air temperature, or the air
  temperature when the room regulates on its floor sensor
- **Outputs** (optional) — the controller's actuator outputs by number, each lit while its room
  is calling for heat; tap one to open its room. One row per controller on a system with
  secondary controllers
- **The last 24 hours** (optional) — a bar under each room marking when it called for heat or
  cooling; press it for the room's temperature and setpoint drawn over those periods
- **No entity lists** — pick the device and the card finds the rooms
- **Visual editor**, and the card's own text in English or Danish, following your Home Assistant
  theme

## Requirements

- A Danfoss Icon controller connected through the
  [danfoss-icon](https://github.com/lassebm/danfoss-icon) ESPHome component, with its rooms showing
  up in Home Assistant. Keep the component up to date: the card follows its latest version
- Home Assistant 2026.11 or later

<!-- ha-marketplace:exclude-start -->

## Install

### Home Assistant Marketplace

[![Open this repository in the Home Assistant Marketplace](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=lassebm&repository=danfoss-icon-card&category=plugin)

The card is not in the Marketplace's catalog yet, so add it from its link. Use the button above,
or:

1. Go to **Settings → Marketplace**.
2. Choose **Add from link** in the upper right, enter `lassebm/danfoss-icon-card` as the
   **GitHub link**, and choose **Add**. If asked for a type, pick **Dashboard**. Adding from a link
   needs the Marketplace to be connected to GitHub; it asks you to if it is not.
3. Open **Danfoss Icon Card** and choose **Install**, then **Install** again to confirm.
4. Reload the browser.

If your dashboard resources are managed in YAML, the Marketplace cannot register the card for you;
the install dialog shows the line to add.

New versions show up under **Settings → Updates**. For a card added from a link, Home Assistant
checks every two days.

### Manual

1. Download `danfoss-icon-card.js` from the
   [latest release](https://github.com/lassebm/danfoss-icon-card/releases/latest) into
   `config/www/`. If you had to create that folder, restart Home Assistant.
2. In **Settings → Dashboards → ⋮ → Resources**, add `/local/danfoss-icon-card.js` as a
   **JavaScript module**.
3. Reload the browser.

<!-- ha-marketplace:exclude-end -->

## Use

Edit a dashboard, choose **Add card**, search for **Danfoss Icon Card**, and pick the ESPHome device
that runs the component. Or in YAML:

```yaml
type: custom:danfoss-icon-card
device: 0123456789abcdef0123456789abcdef
```

### Options

| Option                | Default     | Description                                                               |
| --------------------- | ----------- | ------------------------------------------------------------------------- |
| `device`              |             | Device id of the ESPHome node. The card editor fills this in.             |
| `title`               | device name | Header text. `""` hides it.                                               |
| `entities`            |             | Room climate entities. Replaces auto-discovery and sets the order.        |
| `show_all_rooms_mode` | `true`      | All Rooms Mode buttons in the header.                                     |
| `show_presets`        | `true`      | Preset and on/off buttons per room. `false` gives a compact one-line row. |
| `show_floor`          | `true`      | Floor (or air) temperature in the room's second line.                     |
| `show_outputs`        | `false`     | The controller's outputs at the bottom of the card.                       |
| `show_history`        | `false`     | Each room's heating and cooling over the last 24 hours, from the recorder. Press a room's bar for its temperature graph. |
| `low_battery`         | `20`        | Battery percentage at or below which a room gets a low-battery badge.     |

### Choosing rooms, order and names

Rooms are sorted by entity id. To pick which rooms are shown, their order, or their names, list
them:

```yaml
type: custom:danfoss-icon-card
entities:
  - climate.kitchen
  - entity: climate.bathroom
    name: Spa
```

`device` is optional here; the card takes it from the first room. Rooms given a `name` can only be
edited as YAML; the visual editor steps aside for them.

A room whose climate entity is hidden in Home Assistant is left out of auto-discovery, which is the
quickest way to drop one room.

## How it behaves

- **Tapping a room** opens Home Assistant's own dialog for it, with history and every control.
- **Setpoint changes** are sent shortly after the last tap (or at once when you then change the
  preset, turn the room off, or leave the page), so a run of taps is one write to the
  controller. The new value is highlighted until the controller confirms it; if it does not within a
  few seconds, the card goes back to showing the value the controller reports.
- **The − button stops one step above the room's minimum.** The minimum itself is "off", which
  you reach with the power button.
- **Off** is the controller's frost-protection setpoint; the component presents it as the climate
  entity's off mode, and the card shows it as "Off" in place of the setpoint. A room that is off
  still lights up, on its row and among the outputs, if the controller heats it to keep it above
  frost.
- **The outputs**, when turned on with `show_outputs`, sit at the bottom of the card. Only outputs
  wired to a room are shown, in order. An output takes the state of its room: orange while the room
  is heating (blue for cooling), grey while it is idle, and faded when the room is off or
  unavailable. That is the room's state — the controller's per-output actuator state is not
  available.
- **With secondary controllers** there is one row of outputs per controller, as each controller
  numbers its outputs from 1.

## How rooms are found

Rooms are the ESPHome climate entities on the chosen device and on its sub-devices. Each room's other
entities (battery, floor temperature, fault, outputs, ...) are matched by the entity ids Home
Assistant derives from the component's names, such as `sensor.kitchen_battery` next to
`climate.kitchen`.

Anything the card cannot find is simply left out. That covers entities you switched off in the
ESPHome config, entities disabled in Home Assistant — and entities whose id you renamed. Rooms set
up as sub-devices in the ESPHome config (as in the component's example) are more forgiving of
renames: there the card matches on the end of the id (`..._battery`) within the room's device.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| The card is not in the card picker | The resource is not loaded: check **Settings → Dashboards → ⋮ → Resources** and reload the browser without cache. With resources managed in YAML, add it there yourself. |
| "Pick the Danfoss Icon device in the card editor" | No `device` is set, and no `entities`. |
| "No rooms found on this device" | The chosen device is not the ESPHome node running the component, or its climate entities are disabled or hidden. |
| A room lacks its battery, fault or floor reading | That entity is off in the ESPHome config, disabled, or has a renamed id. See [How rooms are found](#how-rooms-are-found). The floor reading also needs `floor: true` on the room in the ESPHome config. |
| An output error stays after the cause is fixed | The controller does not clear these errors by itself: power-cycle it. |
| Every room says "Unavailable" | Home Assistant has lost the ESPHome node itself (power, Wi-Fi). |
| No outputs | `show_outputs` is off, no outputs are assigned, or the Outputs (or, with secondary controllers, Controller) entity of any one room is missing or unavailable. |
| No bar under a room with `show_history` on | The recorder does not record the room's climate entity (or the history integration is off), or the room is unavailable. The bar starts where the recorded history starts. |
| No All Rooms Mode buttons | `show_all_rooms_mode` is off, or `all_rooms_mode: false` is set in the ESPHome config. Without that entity the card editor cannot find the device by itself either; pick it by hand. |
| Everything is greyed out under a red banner | The node has lost its link to the controller. The values shown are the last ones received, and the controls are switched off until the link is back. |
| The − / + buttons are greyed out | The room's setpoint is not known yet, which is normal for a moment after the node restarts. |

<!-- ha-marketplace:exclude-start -->

## Development

```sh
npm install
npm run dev        # demo page with a simulated system; try ?faults, ?multi, ?offline, ?dark
npm test           # unit tests
npm run typecheck
npm run build      # dist/danfoss-icon-card.js
npm run build:dev  # dist/danfoss-icon-card-dev.js, to run next to an installed release
```

`demo/` stands in for Home Assistant, with stub elements and mock state, so the card can be worked
on without one. `script/screenshots` retakes the images in this README from it. To try a build in a
real Home Assistant, copy `dist/danfoss-icon-card.js` to `config/www/` and add it as a resource as
in the manual install; add `?v=2` (and so on) to the resource URL after each rebuild to get past
the browser cache.

With the released card already installed, a second copy under the same name would not load: use
`npm run build:dev` instead. It builds `dist/danfoss-icon-card-dev.js`, the same card under the type
`custom:danfoss-icon-card-dev` ("Danfoss Icon Card (dev)" in the card picker), which can be added
to a dashboard beside the released one.

Pushing a version tag (`v1.2.3`) builds the card and publishes a GitHub release with the file
attached, which is where the Marketplace downloads it from. Notes for contributors and coding agents
are in [AGENTS.md](AGENTS.md).

<!-- ha-marketplace:exclude-end -->

## Disclaimer

Not affiliated with, authorized by, or endorsed by Danfoss. "Danfoss" and "Icon" are trademarks of
their respective owners, used here only to describe compatibility. Provided as-is, without warranty
of any kind.

## License

[MIT](LICENSE).
