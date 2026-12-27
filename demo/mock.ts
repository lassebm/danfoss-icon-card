// A stand-in for Home Assistant, for developing the card outside it: `npm run dev`.
// It stubs the two HA elements the card uses and feeds it a small simulated system whose
// services mutate the mock state, so the controls can be exercised.

import * as mdi from "@mdi/js";
import "../src/danfoss-icon-card";
import type { HistoryState } from "../src/history";
import type { CardConfig, HassEntity, HomeAssistant } from "../src/types";

class HaCard extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `<style>:host{display:block;background:var(--card-background-color);
      border-radius:12px;border:1px solid var(--divider-color);color:var(--primary-text-color)}
      </style><slot></slot>`;
  }
}
customElements.define("ha-card", HaCard);

class HaIcon extends HTMLElement {
  private _icon = "";
  set icon(value: string) {
    this._icon = value;
    this._render();
  }
  connectedCallback() {
    this._icon ||= this.getAttribute("icon") ?? "";
    this._render();
  }
  private _render() {
    const key =
      "mdi" +
      this._icon
        .replace(/^mdi:/, "")
        .split("-")
        .map((part) => part[0].toUpperCase() + part.slice(1))
        .join("");
    const path = (mdi as Record<string, string>)[key] ?? "";
    this.style.display = "inline-flex";
    this.innerHTML = `<svg viewBox="0 0 24 24" style="width:var(--mdc-icon-size,24px);
      height:var(--mdc-icon-size,24px);fill:currentColor"><path d="${path}"/></svg>`;
  }
}
customElements.define("ha-icon", HaIcon);

const devices = {
  node: { id: "node", name: "Danfoss Icon" },
  kitchen: { id: "kitchen", name: "Kitchen", parent_device_id: "node" },
  bedroom: { id: "bedroom", name: "Bedroom", parent_device_id: "node" },
  entrance: { id: "entrance", name: "Entrance", parent_device_id: "node" },
  bathroom: { id: "bathroom", name: "Bathroom", parent_device_id: "node" },
  attic: { id: "attic", name: "Attic", parent_device_id: "node" },
  office: { id: "office", name: "Office", parent_device_id: "node" },
};

const entities: Record<string, { entity_id: string; device_id: string }> = {};
const states: Record<string, HassEntity> = {};
function add(device_id: string, entity_id: string, state: string, attributes = {}) {
  entities[entity_id] = { entity_id, device_id };
  states[entity_id] = { entity_id, state, attributes };
}

function room(
  id: string,
  current: number,
  target: number,
  outputs: string,
  extra: { action?: string; preset?: string; off?: boolean; battery?: number; fault?: string },
) {
  add(id, `climate.${id}`, extra.off ? "off" : "heat", {
    friendly_name: devices[id as keyof typeof devices].name,
    current_temperature: current,
    temperature: extra.off ? 5 : target,
    hvac_action: extra.action ?? "idle",
    preset_mode: extra.preset ?? "home",
    preset_modes: ["home", "away", "sleep"],
    hvac_modes: ["off", "heat"],
    min_temp: 5,
    max_temp: 35,
    target_temp_step: 0.5,
  });
  add(id, `sensor.${id}_room_temperature`, String(current));
  add(id, `sensor.${id}_battery`, String(extra.battery ?? 80));
  add(id, `sensor.${id}_outputs`, outputs);
  add(id, `sensor.${id}_heating_demand`, extra.action ? "60" : "0");
  add(id, `sensor.${id}_fault`, extra.fault ?? "OK");
  add(id, `binary_sensor.${id}_problem`, extra.fault ? "on" : "off");
}

const params = new URLSearchParams(location.search);
const faults = params.has("faults");

room("kitchen", 21.4, 21.5, "#1, #2, #3", { action: "heating" });
room("bedroom", 18.9, 18, "#4", { preset: "sleep", battery: faults ? 12 : 64 });
room("entrance", 17.2, 20, "#5", { off: true });
room("bathroom", 24.6, 25, "#7, #8", {
  action: "heating",
  fault: faults ? "No actuator detected on #7, #8" : undefined,
});
add("bathroom", "sensor.bathroom_floor", "27.3");
add("bathroom", "sensor.bathroom_floor_sensor_mode", "Dual");

// ?multi adds rooms on a secondary controller, whose outputs are numbered from 1 again.
if (params.has("multi")) {
  room("attic", 19.8, 20, "#1, #2", { action: "heating" });
  room("office", 20.6, 20.5, "#3", {});
  for (const id of ["kitchen", "bedroom", "entrance", "bathroom", "attic", "office"]) {
    add(id, `sensor.${id}_controller`, id === "attic" || id === "office" ? "2" : "1");
  }
}

add("node", "select.danfoss_icon_all_rooms_mode", "Mixed", {
  options: ["Home", "Away", "Sleep", "Off", "Mixed"],
});
add("node", "binary_sensor.danfoss_icon_connection", "on");
add("node", "binary_sensor.danfoss_icon_problem", faults ? "on" : "off");
add("node", "sensor.danfoss_icon_fault", faults ? "Output error" : "OK");

// The page shows the default and the compact layout; ?only=default or ?only=compact shows one.
// ?history shows each room's last 24 hours; ?history=open with these rooms' graphs opened.
const OPENED = ["Bathroom", "Kitchen"];
const history: Partial<CardConfig> = { show_history: params.has("history") };
const layouts: Record<string, Partial<CardConfig>> = {
  default: { show_outputs: true, ...history },
  compact: { title: "Compact", show_presets: false, show_outputs: true, ...history },
};

// A made-up last 24 hours per room: the stretches it heated, in hours before now, each ending in
// what the room is doing now, and where its setpoint was changed. The office was unreachable for
// a while; the entrance was turned off.
const HEATED: Record<string, [number, number][]> = {
  kitchen: [[23.4, 22.1], [19.8, 18.1], [15, 13.6], [10.5, 9.4], [7.2, 5.1], [3.4, 2.3], [0.8, 0]],
  bedroom: [[22, 21.2], [14.5, 13.9], [6.3, 5.6]],
  entrance: [[23, 21.5], [18.4, 17.2]],
  bathroom: [[24, 20.5], [19.6, 16.2], [15, 11.8], [10.9, 7], [6.2, 2.9], [2.1, 0]],
  attic: [[21, 19], [16.5, 15.4], [12, 10.2], [6.8, 5.5], [1.5, 0]],
  office: [[20, 19.2], [9, 8.1], [3.1, 2.6]],
};
const UNREACHABLE: Record<string, [number, number]> = { office: [15.5, 12] };
const EARLIER_TARGET: Record<string, [number, number]> = { bedroom: [20, 11], kitchen: [20, 7.3] };
const TURNED_OFF: Record<string, number> = { entrance: 16 };

function fakeHistory(entityId: string): HistoryState[] {
  const id = entityId.replace("climate.", "");
  const now = Date.now() / 1000;
  const attrs = states[entityId].attributes;
  const STEP = 1 / 6; // a record every ten minutes
  // The room's temperature, simulated forwards: the floor is slow to warm up and to cool down.
  const rows: { ago: number; heating: boolean; temperature: number }[] = [];
  let warmth = 0.3;
  let temperature = 0;
  for (let ago = 24; ago > -STEP / 2; ago -= STEP) {
    const heating = (HEATED[id] ?? []).some(([from, to]) => ago <= from && ago > to - STEP / 2);
    warmth += ((heating ? 1 : 0) - warmth) * 0.12;
    // It loses more heat the warmer it is, so it settles instead of drifting.
    temperature += (warmth * 0.75 - 0.24 - temperature * 0.25) * STEP;
    temperature += Math.sin(ago * 2.3 + id.length) * 0.012;
    rows.push({ ago, heating, temperature });
  }
  // Shifted to end at the temperature the room has now.
  const shift = attrs.current_temperature - temperature;
  const [earlierTarget, earlierUntil] = EARLIER_TARGET[id] ?? [];
  return rows.map(({ ago, heating, temperature }) => {
    const lu = now - Math.max(ago, 0) * 3600;
    const gap = UNREACHABLE[id];
    if (gap && ago <= gap[0] && ago > gap[1]) return { s: "unavailable", a: {}, lu };
    const off = ago <= (TURNED_OFF[id] ?? -1);
    return {
      s: off ? "off" : "heat",
      a: {
        hvac_action: heating ? "heating" : "idle",
        current_temperature: Math.round((temperature + shift) * 10) / 10,
        temperature: off ? 5 : ago > earlierUntil ? earlierTarget : (attrs.temperature as number),
      },
      lu,
    };
  });
}

const cards = Object.entries(layouts)
  .filter(([name]) => !params.has("only") || params.get("only") === name)
  .map(([, config]) => {
    const host = document.createElement("div");
    host.className = "card";
    const card = document.createElement("danfoss-icon-card") as HTMLElement & {
      hass: HomeAssistant;
      setConfig(config: CardConfig): void;
    };
    card.setConfig({ type: "custom:danfoss-icon-card", device: "node", ...config });
    host.append(card);
    document.body.append(host);
    return card;
  });

function update(entityId: string, state?: string, attributes: object = {}) {
  const old = states[entityId];
  states[entityId] = {
    ...old,
    state: state ?? old.state,
    attributes: { ...old.attributes, ...attributes },
  };
}

function publish() {
  const hass: HomeAssistant = {
    states: { ...states },
    entities,
    devices,
    formatEntityName: (stateObj) => stateObj.attributes.friendly_name ?? stateObj.entity_id,
    locale: { language: params.get("lang") ?? "en" },
    async callWS<T>(message: { type: string; [key: string]: unknown }) {
      console.log(message.type, message);
      const ids = message.entity_ids as string[];
      return Object.fromEntries(ids.map((id) => [id, fakeHistory(id)])) as T;
    },
    async callService(domain, service, data = {}) {
      console.log(`${domain}.${service}`, data);
      const id = data.entity_id as string;
      // Answer like the real thing: a moment later, not instantly.
      setTimeout(() => {
        if (service === "set_temperature") {
          const min = states[id].attributes.min_temp;
          update(id, data.temperature === min ? "off" : "heat", { temperature: data.temperature });
        }
        if (service === "set_preset_mode") update(id, undefined, { preset_mode: data.preset_mode });
        if (service === "set_hvac_mode") {
          update(id, data.hvac_mode as string, { temperature: data.hvac_mode === "off" ? 5 : 21 });
        }
        if (service === "select_option") {
          const option = data.option as string;
          update(id, option);
          for (const climate of Object.keys(states).filter((e) => e.startsWith("climate."))) {
            if (option === "Off") update(climate, "off", { temperature: 5 });
            else update(climate, "heat", { preset_mode: option.toLowerCase(), temperature: 21 });
          }
        }
        publish();
      }, 400);
    },
  };
  for (const card of cards) card.hass = hass;
}

if (params.has("offline")) update("binary_sensor.danfoss_icon_connection", "off");
document.documentElement.classList.toggle("dark", params.has("dark"));
// ?shot hides the help line, for taking the README screenshot.
if (params.has("shot")) document.querySelector("p")?.remove();
// ?w=300 sets the cards' width, to check narrow layouts.
if (params.has("w")) {
  for (const card of cards) card.parentElement!.style.width = `${params.get("w")}px`;
}
if (params.get("history") === "open") {
  setTimeout(() => {
    for (const card of cards) {
      for (const room of card.shadowRoot!.querySelectorAll(".room")) {
        const name = room.querySelector(".name-text")?.textContent ?? "";
        if (OPENED.includes(name)) room.querySelector<HTMLElement>("button.history")?.click();
      }
    }
  }, 300);
}
document.addEventListener("hass-more-info", (ev) =>
  console.log("more-info", (ev as CustomEvent).detail.entityId),
);
publish();
