// A stand-in for Home Assistant, for developing the card outside it: `npm run dev`.
// It stubs the two HA elements the card uses and feeds it a small simulated system whose
// services mutate the mock state, so the controls can be exercised.

import * as mdi from "@mdi/js";
import "../src/danfoss-icon-card";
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
  fault: faults ? "Floor sensor disconnected" : undefined,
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
add("node", "sensor.danfoss_icon_fault", faults ? "Radio module missing" : "OK");

// The page shows the default and the compact layout; ?only=default or ?only=compact shows one.
const layouts: Record<string, Partial<CardConfig>> = {
  default: { show_outputs: true },
  compact: { title: "Compact", show_presets: false, show_outputs: true },
};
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
document.addEventListener("hass-more-info", (ev) =>
  console.log("more-info", (ev as CustomEvent).detail.entityId),
);
publish();
