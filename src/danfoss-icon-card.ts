import { LitElement, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import {
  discover,
  findControllers,
  parentOf,
  sameIntegrationAsNode,
  systemEntityIds,
} from "./discovery";
import {
  GRAPH,
  activeShare,
  activityIn,
  bandsPath,
  extend,
  historyFrom,
  hourMarks,
  linePath,
  rangeOf,
  sample,
  segmentsIn,
  trim,
  type HistoryState,
  type RoomHistory,
} from "./history";
import { languageOf, localize, localizeIn, numberLocale, type LocalizeKey } from "./localize";
import { buildStrip, parseOutputs } from "./outputs";
import { cardStyles } from "./styles";
import type { CardConfig, HassEntity, HomeAssistant, Room, System } from "./types";

// Set by the build: `npm run build:dev` names the card apart from an installed release.
declare const __DEV_BUILD__: boolean;
const CARD_TYPE = __DEV_BUILD__ ? "danfoss-icon-card-dev" : "danfoss-icon-card";

const DEFAULTS = {
  show_all_rooms_mode: true,
  show_presets: true,
  show_floor: true,
  show_outputs: false,
  show_history: false,
  low_battery: 20,
};

const PRESETS = ["home", "away", "sleep"] as const;
const MODE_ICONS: Record<string, string> = {
  home: "mdi:home",
  away: "mdi:account-arrow-right",
  sleep: "mdi:bed",
  off: "mdi:power",
};

// A burst of +/- taps is sent as one write, this long after the last tap.
const SETPOINT_DEBOUNCE_MS = 700;
// How long a sent setpoint stays on screen while waiting for the controller to confirm it.
const SETPOINT_CONFIRM_MS = 6000;
// The time a room's history strip covers, and how often it is redrawn to move along.
const HISTORY_MS = 24 * 60 * 60 * 1000;
const HISTORY_REDRAW_MS = 5 * 60 * 1000;
// Home Assistant drops its connection in a tab hidden this long, and the card then misses what
// the rooms did: on coming back, the history is fetched again.
const HISTORY_HIDDEN_MS = 4 * 60 * 1000;
// A failed fetch is tried again at the next redraws, this many times: Home Assistant may still
// be starting. One without the history integration never answers.
const HISTORY_RETRIES = 3;

interface PendingSetpoint {
  value: number;
  sent: boolean;
  /** The target the room reported when the write was sent. */
  reported?: unknown;
  timer: ReturnType<typeof setTimeout>;
}

// The language of the last `hass` seen, for the config form: its label callback gets no `hass`.
let formLanguage = document.documentElement.lang || "en";

// What a room is doing. Heating or cooling shows whatever the room's mode is: an "off" room is
// parked at its frost-protection setpoint, and the controller still heats it below that.
function activityOf(climate?: HassEntity): "unavailable" | "heating" | "cooling" | "off" | "idle" {
  if (isUnavailable(climate)) return "unavailable";
  const action = climate!.attributes.hvac_action;
  if (action === "heating" || action === "cooling") return action;
  return climate!.state === "off" ? "off" : "idle";
}

const percentOf = (fraction: number) => `${(fraction * 100).toFixed(2)}%`;

const isUnavailable = (state?: HassEntity) =>
  !state || state.state === "unavailable" || state.state === "unknown";

export class DanfossIconCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
  };

  static styles = cardStyles;

  declare hass?: HomeAssistant;
  declare _config?: CardConfig;

  private _system?: System;
  private _systemKey?: [unknown, unknown, unknown];
  private _pending = new Map<string, PendingSetpoint>();
  // Each room's last 24 hours: fetched, then extended from the live state. It is fetched again
  // whenever the card may have missed something: see `_refetchHistory`.
  private _history?: Map<string, RoomHistory>;
  /** The rooms the history was last asked for; undefined to ask again. */
  private _historyKey?: string;
  /** Told apart from an earlier fetch for the same rooms that is still under way. */
  private _historyFetch = 0;
  /** How many fetches in a row have failed; undefined when the last one did not. */
  private _historyFailures?: number;
  private _hours?: { key: string; template: TemplateResult };
  private _historyTimer?: ReturnType<typeof setInterval>;
  private _hiddenAt?: number;
  // The rooms whose strip is opened up into a graph.
  private _open = new Set<string>();

  // The visual editor, as a form Home Assistant renders from this schema.
  static getConfigForm() {
    return {
      schema: [
        { name: "device", selector: { device: { integration: "esphome" } } },
        { name: "title", selector: { text: {} } },
        { name: "entities", selector: { entity: { domain: "climate", multiple: true } } },
        {
          type: "grid",
          name: "",
          schema: [
            "show_all_rooms_mode",
            "show_presets",
            "show_floor",
            "show_outputs",
            "show_history",
          ].map((name) => ({
            name,
            default: DEFAULTS[name as keyof typeof DEFAULTS],
            selector: { boolean: {} },
          })),
        },
        {
          name: "low_battery",
          default: DEFAULTS.low_battery,
          selector: { number: { min: 0, max: 100, mode: "box", unit_of_measurement: "%" } },
        },
      ],
      computeLabel: (field: { name: string }) =>
        localizeIn(formLanguage, `editor.${field.name}` as LocalizeKey),
      // The entity picker holds plain ids only, so rooms with custom names stay in YAML.
      assertConfig: (config: CardConfig) => {
        if ((config.entities ?? []).some((e) => typeof e !== "string")) {
          throw new Error(localizeIn(formLanguage, "editor.yaml_entities"));
        }
      },
    };
  }

  static getStubConfig(hass: HomeAssistant): Partial<CardConfig> {
    return { device: findControllers(hass)[0], ...DEFAULTS };
  }

  setConfig(config: CardConfig) {
    if (!config) throw new Error("Invalid configuration");
    if (config.entities !== undefined && !Array.isArray(config.entities)) {
      throw new Error("entities must be a list of climate entities");
    }
    for (const e of config.entities ?? []) {
      const id = typeof e === "string" ? e : e?.entity;
      if (typeof id !== "string" || !id.startsWith("climate.")) {
        throw new Error("entities must be a list of climate entities");
      }
    }
    this._config = { ...DEFAULTS, ...config };
  }

  getCardSize() {
    const rooms = this._system?.rooms.length ?? 4;
    const history = this._config?.show_history ? Math.ceil(rooms / 3) : 0;
    return 1 + rooms * (this._config?.show_presets ? 2 : 1) + history;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 9 };
  }

  // Leaving the view, or the page, must not lose a setpoint the user saw being set.
  private _onPageHide = () => this._flush();

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener("pagehide", this._onPageHide);
    document.addEventListener("visibilitychange", this._onVisibility);
    this._historyTimer = setInterval(this._onHistoryTick, HISTORY_REDRAW_MS);
    // Back on the page (Home Assistant keeps a view's cards): the history is fetched again.
    this.requestUpdate();
  }

  private _refetchHistory() {
    this._historyKey = undefined;
    this.requestUpdate();
  }

  // Moves the strips along, forgets what has left them, and retries a fetch that failed.
  private _onHistoryTick = () => {
    for (const history of this._history?.values() ?? []) trim(history, Date.now() - HISTORY_MS);
    if (this._historyFailures && this._historyFailures <= HISTORY_RETRIES) this._refetchHistory();
    else if (this._history) this.requestUpdate();
  };

  private _onVisibility = () => {
    if (document.visibilityState === "hidden") {
      this._hiddenAt = Date.now();
    } else if (this._hiddenAt !== undefined) {
      if (Date.now() - this._hiddenAt > HISTORY_HIDDEN_MS) this._refetchHistory();
      this._hiddenAt = undefined;
    }
  };

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener("pagehide", this._onPageHide);
    this._flush();
    for (const pending of this._pending.values()) clearTimeout(pending.timer);
    this._pending.clear();
    // The history is not kept up while the card is away.
    document.removeEventListener("visibilitychange", this._onVisibility);
    clearInterval(this._historyTimer);
    this._history = undefined;
    this._historyKey = undefined;
    this._hiddenAt = undefined;
    this.requestUpdate();
  }

  private _getSystem(): System {
    const hass = this.hass!;
    const key: [unknown, unknown, unknown] = [hass.entities, hass.devices, this._config];
    if (!this._system || !this._systemKey || key.some((k, i) => k !== this._systemKey![i])) {
      this._system = discover(hass, this._config!);
      this._systemKey = key;
    }
    return this._system;
  }

  // `hass` is replaced on every state change anywhere in Home Assistant; re-render only when
  // something this card shows has changed.
  protected shouldUpdate(changed: PropertyValues): boolean {
    if (changed.has("_config")) return true;
    const old = changed.get("hass") as HomeAssistant | undefined;
    if (!old || !this.hass || !this._config) return true;
    if (
      old.entities !== this.hass.entities ||
      old.devices !== this.hass.devices ||
      old.locale !== this.hass.locale ||
      old.connected !== this.hass.connected ||
      languageOf(old) !== languageOf(this.hass)
    ) {
      return true;
    }
    return systemEntityIds(this._getSystem()).some(
      (id) => old.states[id] !== this.hass!.states[id],
    );
  }

  protected willUpdate(changed: PropertyValues) {
    if (this.hass) formLanguage = languageOf(this.hass);
    // The connection is back: what the rooms did meanwhile is only in the recorder.
    const old = changed.get("hass") as HomeAssistant | undefined;
    if (old?.connected === false && this.hass?.connected !== false) {
      this._historyKey = undefined;
      this._historyFailures = undefined;
    }
    // Drop a sent setpoint once the room reports a new target: the value sent, or whatever the
    // controller made of it (it clamps to the room's limits).
    for (const [entityId, pending] of this._pending) {
      const reported = this.hass?.states[entityId]?.attributes.temperature;
      if (pending.sent && (reported === pending.value || reported !== pending.reported)) {
        clearTimeout(pending.timer);
        this._pending.delete(entityId);
      }
    }
    for (const [entityId, history] of this._history ?? []) {
      const state = this.hass?.states[entityId];
      extend(history.changes, Date.now(), activityIn(state?.state, state?.attributes));
      sample(history.samples, Date.now(), state?.state, state?.attributes);
    }
  }

  protected updated() {
    if (!this.hass || !this._config?.show_history || !this.isConnected) return;
    // Only rooms that exist: Home Assistant refuses the whole request over one unknown id.
    const rooms = this._getSystem().rooms.map((room) => room.climate);
    const ids = [...new Set(rooms)].filter((id) => this.hass!.states[id]);
    const key = ids.join();
    if (key === this._historyKey) return;
    // What is on screen stays there until the answer replaces it.
    this._historyKey = key;
    this._historyFetch++;
    if (ids.length) this._fetchHistory(ids, this._historyFetch);
    else this._history = undefined;
  }

  // The heating / cooling action is an attribute of the climate entity, so the history is
  // fetched with attributes. Without a recorder, or for a room it does not record, no strip.
  private async _fetchHistory(ids: string[], fetch: number) {
    let result: Record<string, HistoryState[]>;
    try {
      result = await this.hass!.callWS({
        type: "history/history_during_period",
        start_time: new Date(Date.now() - HISTORY_MS).toISOString(),
        entity_ids: ids,
        include_start_time_state: true,
        significant_changes_only: false,
        no_attributes: false,
      });
    } catch {
      if (fetch === this._historyFetch) this._historyFailures = (this._historyFailures ?? 0) + 1;
      return;
    }
    if (fetch !== this._historyFetch) return;
    this._historyFailures = undefined;
    this._history = new Map();
    for (const id of ids) {
      const history = historyFrom(result?.[id] ?? [], Date.now());
      if (history.changes.length) this._history.set(id, history);
    }
    this.requestUpdate();
  }

  private _t(key: LocalizeKey) {
    return localize(this.hass, key);
  }

  private _temp(value: unknown): string | undefined {
    const n = typeof value === "string" && value !== "" ? Number(value) : value;
    if (typeof n !== "number" || !Number.isFinite(n)) return undefined;
    const text = n.toLocaleString(numberLocale(this.hass), {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
    return `${text}°`;
  }

  private _moreInfo(entityId: string) {
    this.dispatchEvent(
      new CustomEvent("hass-more-info", {
        detail: { entityId },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private _step(entityId: string, direction: 1 | -1) {
    const state = this.hass?.states[entityId];
    if (!state) return;
    const attrs = state.attributes;
    const previous = this._pending.get(entityId);
    // An unknown setpoint (before the first poll, or with the controller link down) is not a
    // number to step from.
    const current = previous ? previous.value : attrs.temperature;
    if (typeof current !== "number" || !Number.isFinite(current)) return;
    const step = Number(attrs.target_temp_step) || 0.5;
    // The room's minimum is the component's "off" (frost protection). The stepper stops one step
    // above it, so that off is only ever reached through the power button, which also takes care
    // of the room's presets.
    const min = typeof attrs.min_temp === "number" ? attrs.min_temp + step : -Infinity;
    const max = typeof attrs.max_temp === "number" ? attrs.max_temp : Infinity;
    // Already at (or beyond) the limit in this direction: nothing to do.
    if (direction > 0 ? current >= max : current <= min) return;
    let next = Math.round((current + direction * step) / step) * step;
    next = Math.round(Math.min(max, Math.max(min, next)) * 100) / 100;

    if (previous) clearTimeout(previous.timer);
    if (next === attrs.temperature && !previous?.sent) {
      // Back where the room already is, with nothing on its way: no write needed.
      this._pending.delete(entityId);
    } else {
      this._pending.set(entityId, {
        value: next,
        sent: false,
        timer: setTimeout(() => this._send(entityId), SETPOINT_DEBOUNCE_MS),
      });
    }
    this.requestUpdate();
  }

  // Write a pending setpoint now. It stays on screen until the room's target changes, the call
  // fails, or the confirmation time runs out.
  private _send(entityId: string) {
    const pending = this._pending.get(entityId);
    if (!pending || pending.sent) return;
    clearTimeout(pending.timer);
    const drop = () => {
      if (this._pending.get(entityId) !== pending) return;
      clearTimeout(pending.timer);
      this._pending.delete(entityId);
      this.requestUpdate();
    };
    // The world may have changed while the taps were waiting. A write through a dead link would
    // queue up in the node, and one to a room turned off meanwhile would turn it back on.
    const climate = this.hass?.states[entityId];
    const writable = !isUnavailable(climate) && climate!.state !== "off";
    if (!this.hass || !writable || (this._system && this._disconnected(this._system))) {
      return drop();
    }
    pending.sent = true;
    pending.reported = this.hass.states[entityId]?.attributes.temperature;
    pending.timer = setTimeout(drop, SETPOINT_CONFIRM_MS);
    this.hass
      .callService("climate", "set_temperature", {
        entity_id: entityId,
        temperature: pending.value,
      })
      .catch(drop);
    this.requestUpdate();
  }

  // Send setpoints still waiting out their debounce: all of them, or one room's. Done before any
  // mode change, because the component applies a setpoint to whichever preset is active when it
  // arrives, and a setpoint arriving after "off" would turn the room back on.
  private _flush(entityId?: string) {
    for (const id of entityId ? [entityId] : [...this._pending.keys()]) this._send(id);
  }

  private _setPreset(entityId: string, preset: string) {
    this._flush(entityId);
    this._call("climate", "set_preset_mode", { entity_id: entityId, preset_mode: preset });
  }

  private _togglePower(entityId: string) {
    this._flush(entityId);
    const off = this.hass?.states[entityId]?.state === "off";
    this._call("climate", "set_hvac_mode", {
      entity_id: entityId,
      hvac_mode: off ? "heat" : "off",
    });
  }

  private _setAllRooms(entityId: string, option: string) {
    this._flush();
    this._call("select", "select_option", { entity_id: entityId, option });
  }

  // Home Assistant shows its own error notification for a failed call.
  private _call(domain: string, service: string, data: Record<string, unknown>) {
    this.hass?.callService(domain, service, data).catch(() => undefined);
  }

  private _chip(
    mode: string,
    label: string,
    active: boolean,
    onClick: () => void,
    options: { disabled?: boolean; toggle?: boolean } = {},
  ): TemplateResult {
    // A button whose label already says what a press does ("Turn on") is not a toggle.
    const pressed = options.toggle === false ? nothing : active ? "true" : "false";
    return html`<button
      class="chip ${mode} ${active ? "active" : ""}"
      title=${label}
      aria-label=${label}
      aria-pressed=${pressed}
      ?disabled=${options.disabled}
      @click=${onClick}
    >
      <ha-icon .icon=${MODE_ICONS[mode]}></ha-icon>
    </button>`;
  }

  private _roomName(room: Room, state?: HassEntity): string {
    if (room.name) return room.name;
    if (!state) return room.climate;
    // A room on the node itself: its own name, without the node's name in front.
    return this.hass!.formatEntityName(state, [{ type: "entity" }]) || room.climate;
  }

  private _disconnected(system: System) {
    return this.hass!.states[system.connection ?? ""]?.state === "off";
  }

  private _renderHeader(system: System) {
    const config = this._config!;
    const title = config.title ?? system.deviceName ?? "";
    const select = config.show_all_rooms_mode
      ? this.hass!.states[system.allRoomsMode ?? ""]
      : undefined;
    if (!title && !select) return nothing;
    const options: string[] = (select?.attributes.options ?? []).filter(
      (o: string) => Object.hasOwn(MODE_ICONS, o.toLowerCase()),
    );
    return html`<div class="header">
      <div class="title">${title}</div>
      ${select && !isUnavailable(select)
        ? html`<div class="all-rooms" role="group" aria-label=${this._t("all_rooms")}>
            <span class="all-rooms-label">
              ${select.state === "Mixed" ? this._t("mixed") : this._t("all_rooms")}
            </span>
            ${options.map((option) => {
              const mode = option.toLowerCase();
              return this._chip(
                mode,
                `${this._t("all_rooms")}: ${this._t(mode as LocalizeKey)}`,
                select.state === option,
                () => this._setAllRooms(select.entity_id, option),
                { disabled: this._disconnected(system) },
              );
            })}
          </div>`
        : nothing}
    </div>`;
  }

  private _renderAlerts(system: System) {
    const states = this.hass!.states;
    const alerts: TemplateResult[] = [];
    if (states[system.connection ?? ""]?.state === "off") {
      alerts.push(
        html`<button class="alert" @click=${() => this._moreInfo(system.connection!)}>
          <ha-icon icon="mdi:lan-disconnect"></ha-icon>
          <span>${this._t("controller_offline")}</span>
        </button>`,
      );
    }
    for (const alarm of system.alarms) {
      if (states[alarm.problem]?.state !== "on") continue;
      const fault = states[alarm.fault ?? ""];
      const detail = !isUnavailable(fault) && fault!.state !== "OK" ? fault!.state : "";
      alerts.push(
        html`<button
          class="alert"
          @click=${() => this._moreInfo(alarm.fault ?? alarm.problem)}
        >
          <ha-icon icon="mdi:alert-circle"></ha-icon>
          <span>${this._t("controller_problem")}${detail ? `: ${detail}` : ""}</span>
        </button>`,
      );
    }
    return alerts;
  }

  // The controllers' actuator outputs, one strip per controller: each output lit while its room
  // calls for heat.
  private _renderStrips(system: System) {
    if (!this._config!.show_outputs) return nothing;
    const states = this.hass!.states;
    // Outputs are numbered per controller. The rooms say which one they are on only when the
    // system has secondary controllers; with no such sensor anywhere there is just the one.
    const single = !system.rooms.some((room) => room.controller);
    const byController = new Map<number, Room[]>();
    for (const room of system.rooms) {
      const controller = single ? 1 : Number(states[room.controller ?? ""]?.state);
      // A room listed twice is still one room.
      if (system.rooms.find((r) => r.climate === room.climate) !== room) continue;
      // With a room's controller or outputs unknown, the strips would show its outputs as free.
      if (!Number.isInteger(controller)) return nothing;
      if (room.outputs && isUnavailable(states[room.outputs])) return nothing;
      byController.set(controller, [...(byController.get(controller) ?? []), room]);
    }
    const strips = [...byController]
      .sort(([a], [b]) => a - b)
      .map(([controller, rooms]) => ({
        controller,
        cells: buildStrip(
          rooms.map((room) => ({ room, channels: parseOutputs(states[room.outputs!]?.state) })),
        ),
      }))
      .filter((strip) => strip.cells.length);
    if (!strips.length) return nothing;
    const several = strips.length > 1 || !single;

    return html`<div class="strips ${this._disconnected(system) ? "stale" : ""}">
      ${strips.map(({ controller, cells }) => {
        const title = `${this._t("controller")} ${controller}`;
        return html`${several ? html`<div class="strip-label">${title}</div>` : nothing}
          <div
            class="strip"
            role="group"
            aria-label=${several ? `${title}: ${this._t("outputs")}` : this._t("outputs")}
          >
            ${cells.map(({ channel, room }) => {
              const climate = states[room.climate];
              const action = activityOf(climate);
              const name = this._roomName(room, climate);
              const label = `${this._t("output")} ${channel}: ${name}`;
              return html`<button
                class="output ${action}"
                title=${label}
                aria-label=${label}
                @click=${() => this._moreInfo(room.climate)}
              >
                ${channel}
              </button>`;
            })}
          </div>`;
      })}
    </div>`;
  }

  // A room's last 24 hours: a band wherever it called for heat (or cooling), over a clock. All
  // rooms' strips cover the same hours. A press opens the strip up into a graph.
  private _renderHistory(room: Room) {
    const history = this._config!.show_history ? this._history?.get(room.climate) : undefined;
    if (!history) return nothing;
    const now = Date.now();
    const from = now - HISTORY_MS;
    const segments = segmentsIn(history.changes, from, now);
    const share = activeShare(segments);
    if (share === undefined) return nothing;

    // The summary names what the room did most, with the share of the time it did that.
    const cooling = activeShare(segments, "cooling")!;
    const heating = activeShare(segments, "heating")!;
    const percent = Math.max(cooling, heating).toLocaleString(numberLocale(this.hass), {
      style: "percent",
      maximumFractionDigits: 0,
    });
    const summary = this._t(cooling > heating ? "cooling_share" : "heating_share").replace(
      "{share}",
      percent,
    );
    const open = this._open.has(room.climate);
    const toggle = () => {
      if (!this._open.delete(room.climate)) this._open.add(room.climate);
      this.requestUpdate();
    };
    if (!open) {
      return html`<button
        class="history"
        title=${summary}
        aria-label=${summary}
        aria-expanded="false"
        @click=${toggle}
      >
        <span class="track">
          ${segments.map(
            ({ start, end, activity }) =>
              html`<span
                class="segment ${activity}"
                style=${`left:${percentOf(start)};width:${percentOf(end - start)}`}
              ></span>`,
          )}
        </span>
        ${this._renderHours(now)}
      </button>`;
    }

    // The graph: the room's temperature (and, dashed, its setpoint) over the bands. Each room
    // has its own temperature scale: the shape is what there is room for, not the level. The
    // line under it gives the numbers.
    const scale = rangeOf(history.samples, from, now);
    const line = (key: "current" | "target") =>
      scale ? linePath(history.samples, key, from, now, scale, key === "target") : "";
    const measured = rangeOf(history.samples, from, now, 0, ["current"]);
    const range = measured ? `${this._temp(measured[0])} – ${this._temp(measured[1])}` : "";
    return html`<button
      class="history open"
      aria-label=${summary}
      aria-expanded="true"
      @click=${toggle}
    >
      <svg class="graph" viewBox="0 0 ${GRAPH.width} ${GRAPH.height}" preserveAspectRatio="none">
        <path class="known" d=${bandsPath(segments, "idle", "heating", "cooling")}></path>
        <path class="band heating" d=${bandsPath(segments, "heating")}></path>
        <path class="band cooling" d=${bandsPath(segments, "cooling")}></path>
        <path class="line target" d=${line("target")}></path>
        <path class="line current" d=${line("current")}></path>
      </svg>
      ${this._renderHours(now)}
      <span class="caption"><span>${summary}</span><span>${range}</span></span>
    </button>`;
  }

  // The clock under a strip: a label at every sixth hour. Every room has its own, so that a
  // strip can be read without the others in view. It follows the user's time settings: the 12 or
  // 24 hour clock, and the server's time zone where they have chosen that.
  private _renderHours(now: number) {
    const locale = this.hass!.locale;
    const hourCycle =
      locale?.time_format === "12" ? "h12" : locale?.time_format === "24" ? "h23" : undefined;
    const language = locale?.time_format === "system" ? undefined : languageOf(this.hass);
    const zone = locale?.time_zone === "server" ? this.hass!.config?.time_zone : undefined;
    // The same for every room, and for every render within the minute.
    const key = [Math.floor(now / 60000), language, hourCycle, zone].join();
    if (this._hours?.key === key) return this._hours.template;

    const hours: TemplateResult[] = [];
    for (const { time, at } of hourMarks(now - HISTORY_MS, now, zone)) {
      // A label at the very edge would stick out of the card.
      if (at < 0.04 || at > 0.96) continue;
      let text: string;
      try {
        text = new Date(time).toLocaleTimeString(language, {
          hour: "numeric",
          hourCycle,
          timeZone: zone,
        });
      } catch {
        text = new Date(time).toLocaleTimeString(language, { hour: "numeric", hourCycle });
      }
      hours.push(html`<span class="hour" style=${`left:${percentOf(at)}`}>${text}</span>`);
    }
    const template = html`<span class="hours" aria-hidden="true">${hours}</span>`;
    this._hours = { key, template };
    return template;
  }

  private _renderRoom(room: Room, system: System) {
    const config = this._config!;
    const states = this.hass!.states;
    const climate = states[room.climate];
    const name = this._roomName(room, climate);

    if (isUnavailable(climate)) {
      return html`<div class="room unavailable">
        <button class="main" @click=${() => this._moreInfo(room.climate)}>
          <span class="shape"><ha-icon icon="mdi:heating-coil"></ha-icon></span>
          <span class="info">
            <span class="name"><span class="name-text">${name}</span></span>
            <span class="secondary">${this._t("unavailable")}</span>
          </span>
        </button>
      </div>`;
    }

    const attrs = climate.attributes;
    const off = climate.state === "off";
    const action = activityOf(climate);
    const icon =
      action === "off"
        ? "mdi:power"
        : action === "cooling"
          ? "mdi:snowflake"
          : "mdi:heating-coil";

    // Secondary line: any fault first, then the temperature the big number is not showing.
    const details: TemplateResult[] = [];
    const reading = (key: LocalizeKey, value: string) =>
      html`<span class="reading">${this._t(key)} ${value}</span>`;
    if (config.show_floor) {
      const regulatesOnFloor = states[room.floorMode ?? ""]?.state === "Floor";
      const air = this._temp(states[room.roomTemperature ?? ""]?.state);
      const floor = this._temp(states[room.floor ?? ""]?.state);
      if (regulatesOnFloor && air) details.push(reading("air", air));
      else if (!regulatesOnFloor && floor) details.push(reading("floor", floor));
    }
    const problem = states[room.problem ?? ""]?.state === "on";
    if (problem) {
      const fault = states[room.fault ?? ""];
      const text = !isUnavailable(fault) && fault!.state !== "OK" ? fault!.state : "";
      details.unshift(html`<span class="fault">${text || this._t("problem")}</span>`);
    }

    const battery = Number(states[room.battery ?? ""]?.state);
    const lowBattery =
      room.battery !== undefined &&
      Number.isFinite(battery) &&
      states[room.battery]?.state !== "" &&
      battery <= (config.low_battery ?? DEFAULTS.low_battery);

    // With the controller link down a write would only queue up in the node: no controls.
    const disabled = this._disconnected(system);
    const pending = this._pending.get(room.climate);
    const target = this._temp(pending?.value ?? attrs.temperature);
    const noTarget = disabled || target === undefined;
    // Without the preset buttons, "Off" itself is the way to turn the room back on.
    const offPill = config.show_presets
      ? html`<div class="stepper off">${this._t("off")}</div>`
      : html`<button
          class="stepper off"
          title=${this._t("turn_on")}
          aria-label=${`${this._t("off")}: ${this._t("turn_on")}`}
          ?disabled=${disabled}
          @click=${() => this._togglePower(room.climate)}
        >
          ${this._t("off")}
        </button>`;
    const stepper = off
      ? offPill
      : html`<div class="stepper ${pending ? "pending" : ""}">
          <button
            title=${this._t("decrease")}
            aria-label=${this._t("decrease")}
            ?disabled=${noTarget}
            @click=${() => this._step(room.climate, -1)}
          >
            <ha-icon icon="mdi:minus"></ha-icon>
          </button>
          <span class="target">${target ?? "–"}</span>
          <button
            title=${this._t("increase")}
            aria-label=${this._t("increase")}
            ?disabled=${noTarget}
            @click=${() => this._step(room.climate, 1)}
          >
            <ha-icon icon="mdi:plus"></ha-icon>
          </button>
        </div>`;

    const presets: string[] = attrs.preset_modes ?? [];
    const chips = config.show_presets
      ? html`<div class="chips">
          ${PRESETS.filter((p) => presets.includes(p)).map((preset) =>
            this._chip(
              preset,
              this._t(preset),
              !off && attrs.preset_mode === preset,
              () => this._setPreset(room.climate, preset),
              { disabled },
            ),
          )}
          ${this._chip(
            "off",
            this._t(off ? "turn_on" : "turn_off"),
            off,
            () => this._togglePower(room.climate),
            { disabled, toggle: false },
          )}
        </div>`
      : nothing;

    const classes = `${action} ${off ? "is-off" : ""} ${config.show_presets ? "" : "compact"}`;
    return html`<div class="room ${classes}">
      <button class="main" @click=${() => this._moreInfo(room.climate)}>
        <span class="shape"><ha-icon .icon=${icon}></ha-icon></span>
        <span class="info">
          <span class="name">
            <span class="name-text">${name}</span>
            ${lowBattery
              ? html`<span class="badge battery" title=${this._t("low_battery")}>
                  <ha-icon icon="mdi:battery-alert-variant-outline"></ha-icon>${battery}%
                </span>`
              : nothing}
            ${problem
              ? html`<span class="badge problem" title=${this._t("problem")}>
                  <ha-icon icon="mdi:alert-circle"></ha-icon>
                </span>`
              : nothing}
          </span>
          ${details.length
            ? html`<span class="secondary ${problem ? "has-fault" : ""}">
                ${details.map((d, i) => html`${i ? " · " : ""}${d}`)}
              </span>`
            : nothing}
        </span>
        <span class="current">${this._temp(attrs.current_temperature) ?? "–"}</span>
      </button>
      <div class="controls">${chips}${stepper}</div>
      ${this._renderHistory(room)}
    </div>`;
  }

  protected render() {
    if (!this.hass || !this._config) return nothing;
    const system = this._getSystem();
    const disconnected = this._disconnected(system);

    let body: unknown;
    if (!system.deviceId && !system.rooms.length) {
      body = html`<div class="empty">${this._t("no_device")}</div>`;
    } else if (!system.rooms.length) {
      body = html`<div class="empty">${this._t("no_rooms")}</div>`;
    } else {
      body = html`<div class="rooms ${disconnected ? "stale" : ""}">
        ${system.rooms.map((room) => this._renderRoom(room, system))}
      </div>`;
    }

    return html`<ha-card>
      ${this._renderHeader(system)} ${this._renderAlerts(system)} ${body}
      ${system.rooms.length ? this._renderStrips(system) : nothing}
    </ha-card>`;
  }
}

if (!customElements.get(CARD_TYPE)) {
  customElements.define(CARD_TYPE, DanfossIconCard);
}

const win = window as unknown as { customCards?: Record<string, unknown>[] };
win.customCards ??= [];
if (!win.customCards.some((card) => card.type === CARD_TYPE)) {
  win.customCards.push({
    type: CARD_TYPE,
    name: __DEV_BUILD__ ? "Danfoss Icon Card (dev)" : "Danfoss Icon Card",
    description: "All rooms of a Danfoss Icon floor-heating system in one card",
    preview: true,
    documentationURL: "https://github.com/lassebm/danfoss-icon-card",
    // Offer this card for an entity of a Danfoss Icon system.
    getEntitySuggestion: (hass: HomeAssistant, entityId: string) => {
      const device = hass.entities[entityId]?.device_id;
      if (!device) return null;
      const node = findControllers(hass).find(
        (id) =>
          (id === device || id === parentOf(hass.devices[device])) &&
          sameIntegrationAsNode(hass, id, entityId),
      );
      return node ? { config: { type: `custom:${CARD_TYPE}`, device: node, ...DEFAULTS } } : null;
    },
  });
}
