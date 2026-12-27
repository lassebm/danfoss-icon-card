# AGENTS.md

Guidance for coding agents (and contributors using them) working in this repo. End-user docs live
in [README.md](README.md); this file is about *working on the code*.

## What this is

A Home Assistant dashboard card (a custom card, installed through the Home Assistant Marketplace)
for a Danfoss Icon floor-heating system. It is the companion to the ESPHome component in
[danfoss-icon](https://github.com/lassebm/danfoss-icon): that repo puts the controller's rooms into
Home Assistant as entities, and this card presents and controls those entities. The card never talks
to the controller, only to Home Assistant.

## Layout

- `src/` — the card.
  - `danfoss-icon-card.ts` — the card element: rendering, service calls, the config form
    (`getConfigForm`), card registration.
  - `discovery.ts` — finds the system's entities in the device and entity registries. Pure.
  - `outputs.ts` — the model behind the controller's row of outputs. Pure.
  - `history.ts` — the model behind a room's 24-hour history strip. Pure.
  - `localize.ts` — the card's own strings (English, Danish).
  - `styles.ts`, `types.ts` — CSS, and the slice of Home Assistant's frontend API the card uses.
- `test/` — vitest: `discovery`, `outputs` and `history` against plain objects, `card` against the real element
  in happy-dom.
- `demo/` — a stand-in for Home Assistant (stub `ha-card` / `ha-icon`, mock state and services) for
  `npm run dev`. Not shipped.
- `images/` — the README screenshots.
- `script/screenshots` — retakes them from the demo page with headless Chrome.
- `hacs.json`, `.github/workflows/` — Marketplace metadata; CI
  (typecheck, tests, build, Marketplace validation) and the release build.
- `dist/` — build output. **Gitignored**; releases carry the built file.

## Build & test

- `npm install`, then:
  - `npm run typecheck` — `tsc --noEmit`.
  - `npm test` — the vitest suite. No Home Assistant needed.
  - `npm run build` — one self-contained ES module, `dist/danfoss-icon-card.js`, with Lit bundled in.
  - `npm run build:dev` — the same card as `dist/danfoss-icon-card-dev.js`, with the element and
    card type `danfoss-icon-card-dev`, to load in a Home Assistant that already has the release
    installed. Never release this file.
  - `npm run dev` — the demo page with hot reload. Query parameters pick the scene: `?faults`,
    `?multi` (a secondary controller), `?offline`, `?dark`, `?history` (the 24-hour strips, from made-up history; `?history=open` with two rooms' graphs opened), `?lang=da`, `?w=300` (card width) and
    `?only=default` / `?only=compact` (one layout). `?shot` hides the help line, for screenshots.
    Service calls are logged to the browser console.
- Run all of typecheck, test and build before committing. CI runs the same, plus the Marketplace
  validation (see Releasing).
- When you change behaviour, add or extend a test. Rendering and interaction go in
  `test/card.test.ts`; matching rules go in `test/discovery.test.ts`.
- When the card's look changes, run `script/screenshots` (it needs Chrome) and look at the images
  it rewrites. The tests do not cover layout. If a card's height changed, adjust that scene's
  height in the script.
- The demo is a model of Home Assistant, not the real thing. The visual editor cannot run there at
  all (Home Assistant renders it from the `getConfigForm` schema), so editor changes need a check in
  a real dashboard: see "Development" in the README.

## Architecture

- **Discovery, then render.** `discover()` turns the registries plus the card config into a `System`
  (rooms, each with its companion entities; All Rooms Mode; connection; controller alarms). It is
  memoized on the identity of `hass.entities`, `hass.devices` and the config. Rendering reads live
  values from `hass.states` for the entity ids in that `System`.
- **Update gating.** Home Assistant replaces `hass` on every state change anywhere. `shouldUpdate`
  re-renders only when an entity in the `System`, a registry, or the language changed. An entity the
  card reads must therefore be listed in `systemEntityIds()`, or its changes will not show.
- **The history strips are fetched, then kept up.** With `show_history`, one
  `history/history_during_period` call (with attributes: the heating / cooling action is one)
  covers all rooms. After that the card extends what it has from the live state, and fetches again
  only when it may have missed something: put back on the page, the connection restored, the tab
  hidden for minutes. Entries older than the 24 hours are dropped. No recorder, or a room it does
  not record, means no strip.
- **Setpoint writes are debounced.** Taps accumulate in `_pending` and go out as one
  `climate.set_temperature` call; the pending value stays on screen until the room reports a new
  target, the call fails, or a timeout passes. Presets, power and All Rooms Mode are sent at once,
  and **flush any waiting setpoint first** (`_flush`): the component writes a setpoint to whichever
  preset is active when it arrives, and a setpoint arriving after "off" turns the room back on. The
  same flush runs when the card is removed.
- **The stepper never writes the room minimum.** It stops one step above: the minimum is "off",
  and only the power button (the component's off mode) handles the presets correctly.
- **A waiting setpoint is re-checked when it is sent**, and dropped if the room was turned off or
  the link went down in the meantime.
- **Never step from an unknown setpoint.** The target is `null` until the node's first poll; the
  room minimum is the component's "off", so a write derived from a missing value can turn a room
  off. Controls are disabled while the controller link is down.

## The entity contract with danfoss-icon

The component gives its entities no machine-readable role, so `discovery.ts` recognises them by the
entity ids Home Assistant derives from the names the component assigns: `Battery`, `Floor`,
`Floor Sensor Mode`, `Room Temperature`, `Fault`, `Problem`, `Outputs`, `Controller`,
`All Rooms Mode`, `Connection`.

The card also depends on some state values:

- `Floor` (the floor sensor mode) and `OK` (no fault);
- the outputs format `#1, #3`, and `none`;
- the room's controller number `1`–`3` (the sensor only exists on a system with secondary
  controllers; no sensor means one controller);
- the All Rooms Mode options `Home` / `Away` / `Sleep` / `Off` / `Mixed`;
- the `home` / `away` / `sleep` presets, the `off` / `heat` modes, and the heating / cooling action.

And on the naming scheme: `<room name> <Name>` for a room on the node, bare names (and an unnamed
climate entity) for a room on its own sub-device, and a `Problem` sensor that no room claims being a
controller's.

- These names and values are defined in the component repo (`esphome/components/danfoss_icon/`,
  mainly `__init__.py`). A change there needs the matching change here, and the reverse. Keep the
  file header of `discovery.ts` and the `ROOM_ROLES` table in step with it.
- Apart from `OK`, fault text is only displayed, never parsed: its wording is not part of the
  contract.
- The rooms' `Heating Demand` sensor is deliberately not used: next to the heating indication it
  would be one more number to explain, and Home Assistant's own graphs show its trend.
- A room's sub-device is a child of the node (`parent_device_id`); a secondary controller's is
  reached via the node (`via_device_id`). `parentOf()` accepts either. Other integrations hang
  devices off the node with `via_device_id` too (Bluetooth proxy), which is why discovery only
  takes entities from the node's own integration.
- Both of the component's layouts must keep working: rooms as sub-devices of the node, and rooms as
  name-prefixed entities on the node itself. The discovery tests have a fixture for each.
- The card must degrade, never break: every companion entity can be absent (switched off in the
  ESPHome config, disabled, renamed). Leave out what is not found.

## Conventions (keep consistent)

- **Terminology:** use **controller** (primary / secondary), as the component does. Don't introduce
  master/slave.
- **Lit without decorators.** Reactive properties are declared in `static properties` with
  `declare` fields (`useDefineForClassFields` is off). A class-field initializer on a reactive
  property would shadow Lit's accessor.
- **Home Assistant elements and theme.** Use `ha-card`, `ha-icon` and theme variables
  (`--primary-text-color`, `--state-climate-heat-color`, ...) with a fallback value, so the card
  follows the user's theme and still renders in the demo. Check both light and dark.
- **No Home Assistant type packages.** `types.ts` declares the few fields the card uses; extend it
  when you need another.
- **Strings** go through `localize()`, with English and Danish entries. English is the fallback and
  defines the keys. Fault text comes from the component and is shown as it is.
- **Config options** are optional with defaults in `DEFAULTS`. A new option needs: `CardConfig`, the
  `getConfigForm` schema, both languages' `editor.*` label, the README options table, and a test.
- **The editor is a schema, not an element.** Keep it to what `getConfigForm` can express; config the
  form cannot show is refused in `assertConfig`, which leaves it to the YAML editor.
- **Names:** `friendly_name` is being phased out by Home Assistant. Use `hass.formatEntityName`.
- **Home Assistant's `ha-*` elements are not a stable API.** The card uses only `ha-card` and
  `ha-icon`; build other controls from native elements.
- Don't make the card depend on anything it cannot get from `hass` (no network requests, no
  storage).

## Releasing and the Marketplace

The rules for publishers are at <https://contributors.home-assistant.io/marketplace/>; check them
before changing anything here. The card requires Home Assistant 2026.11, set as `homeassistant` in
`hacs.json`, and has no code paths for older versions.

- The Marketplace looks for `danfoss-icon-card.js` in the latest release's assets, then the repo
  root, then `dist/`. Pushing a `v*` tag runs `.github/workflows/release.yml`, which builds the
  card and creates the release with the file on it. Don't create releases by hand: they would have
  no file. The file name must stay equal to the repo name and to `filename` in `hacs.json`.
- Keep the card one self-contained file.
- To release: `npm version <x.y.z>` (it updates `package.json` and `package-lock.json`, commits,
  and tags `v<x.y.z>`), then `git push --follow-tags`. The workflow refuses a tag that does not
  match `package.json`.
- Raise `homeassistant` in `hacs.json` when the card starts to need a newer version.
- CI runs `hacs/action` with `category: plugin` ("Dashboard" in the interface). It validates the
  published repo, not the checkout: it needs a public repo with a description, topics, issues
  enabled, and a release carrying the file. So it fails until the first release exists, and it is
  skipped on pull requests from forks, where it would validate the fork.
- The default catalog is a pull request to `hacs/default` (the `plugin` file). It needs at
  least one release, images in the README, and the validation action passing with nothing ignored.
- README sections between `<!-- ha-marketplace:exclude-start -->` and `...exclude-end -->` are left
  out of the card's Marketplace page (2026.12 and later). Use them for install and development
  steps.

## Don't

- Commit `dist/` or `node_modules/`.
- Add a runtime dependency without a clear reason: everything ships to the browser in one file.
- Hard-code entity ids, room names or a device id outside tests and the demo.
