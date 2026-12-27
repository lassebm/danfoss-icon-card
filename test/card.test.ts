// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../src/danfoss-icon-card";
import { DanfossIconCard } from "../src/danfoss-icon-card";
import type { HassEntity, HomeAssistant } from "../src/types";

function makeHass(overrides: Record<string, Partial<HassEntity>> = {}): HomeAssistant {
  const states: Record<string, HassEntity> = {};
  const entities: HomeAssistant["entities"] = {};
  const add = (device_id: string, entity_id: string, state: string, attributes = {}) => {
    entities[entity_id] = { entity_id, device_id };
    states[entity_id] = { entity_id, state, attributes, ...overrides[entity_id] };
  };
  add("kitchen", "climate.kitchen", "heat", {
    current_temperature: 21.4,
    temperature: 21.5,
    hvac_action: "heating",
    preset_mode: "home",
    preset_modes: ["home", "away", "sleep"],
    min_temp: 5,
    max_temp: 30,
    target_temp_step: 0.5,
  });
  add("kitchen", "sensor.kitchen_battery", "15");
  add("kitchen", "sensor.kitchen_outputs", "#2, #4");
  add("kitchen", "sensor.kitchen_fault", "Thermostat missing");
  add("kitchen", "binary_sensor.kitchen_problem", "on");
  add("node", "select.danfoss_icon_all_rooms_mode", "Home", {
    options: ["Home", "Away", "Sleep", "Off", "Mixed"],
  });
  add("node", "binary_sensor.danfoss_icon_connection", "on");
  return {
    states,
    entities,
    devices: {
      node: { id: "node", name: "Danfoss Icon" },
      kitchen: { id: "kitchen", name: "Kitchen", parent_device_id: "node" },
    },
    locale: { language: "en" },
    callService: vi.fn(async () => undefined),
    callWS: vi.fn(async () => ({})) as HomeAssistant["callWS"],
    formatEntityName: vi.fn((stateObj: HassEntity) => stateObj.entity_id),
  };
}

async function mount(hass: HomeAssistant, config: object = {}) {
  const card = document.createElement("danfoss-icon-card") as DanfossIconCard;
  card.setConfig({
    type: "custom:danfoss-icon-card",
    device: "node",
    show_outputs: true,
    ...config,
  });
  card.hass = hass;
  document.body.append(card);
  await card.updateComplete;
  return card;
}

const $ = (card: DanfossIconCard, selector: string) =>
  card.shadowRoot!.querySelector<HTMLElement>(selector);
const stepperButtons = (card: DanfossIconCard) => [
  ...card.shadowRoot!.querySelectorAll<HTMLElement>(".stepper button"),
];
const text = (card: DanfossIconCard, selector: string) =>
  $(card, selector)?.textContent?.replace(/\s+/g, " ").trim();

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("danfoss-icon-card", () => {
  it("renders a room with its state, badges and fault", async () => {
    const card = await mount(makeHass());
    expect(text(card, ".title")).toBe("Danfoss Icon");
    expect(text(card, ".name-text")).toBe("Kitchen");
    expect(text(card, ".current")).toBe("21.4°");
    expect(text(card, ".target")).toBe("21.5°");
    expect($(card, ".room")!.classList.contains("heating")).toBe(true);
    expect(text(card, ".badge.battery")).toBe("15%");
    expect(text(card, ".fault")).toBe("Thermostat missing");
    // Only a line with a fault may wrap.
    expect(card.shadowRoot!.querySelectorAll(".secondary.has-fault")).toHaveLength(1);
    expect($(card, ".chips .chip.home")!.classList.contains("active")).toBe(true);
    expect($(card, ".alert")).toBeNull();
  });

  it("lights the room's outputs on the strip while it heats", async () => {
    const card = await mount(makeHass());
    const outputs = [...card.shadowRoot!.querySelectorAll<HTMLElement>(".strip .output")];
    expect(outputs.map((o) => o.textContent!.trim())).toEqual(["2", "4"]);
    expect(outputs.map((o) => o.classList.contains("heating"))).toEqual([true, true]);
    expect(outputs[0].title).toBe("Output 2: Kitchen");
    // The strip is opt-in.
    const plain = await mount(makeHass(), { show_outputs: undefined });
    expect($(plain, ".strip")).toBeNull();
    // One controller: no label.
    expect($(card, ".strip-label")).toBeNull();
    // A room listed twice is drawn once; unknown outputs mean no strip.
    const twice = await mount(makeHass(), { entities: ["climate.kitchen", "climate.kitchen"] });
    expect(twice.shadowRoot!.querySelectorAll(".strip .output")).toHaveLength(2);
    const unknown = await mount(makeHass({ "sensor.kitchen_outputs": { state: "unavailable" } }));
    expect($(unknown, ".strip")).toBeNull();
  });

  it("draws one row of outputs per controller", async () => {
    const hass = makeHass();
    const add = (device_id: string, entity_id: string, state: string, attributes = {}) => {
      hass.entities[entity_id] = { entity_id, device_id };
      hass.states[entity_id] = { entity_id, state, attributes };
    };
    hass.devices.attic = { id: "attic", name: "Attic", parent_device_id: "node" };
    add("attic", "climate.attic", "heat", { hvac_action: "idle", temperature: 19 });
    // The same output number as the kitchen's, on another controller.
    add("attic", "sensor.attic_outputs", "#2");
    add("attic", "sensor.attic_controller", "2");
    add("kitchen", "sensor.kitchen_controller", "1");
    const card = await mount(hass);
    const labels = [...card.shadowRoot!.querySelectorAll(".strip-label")];
    expect(labels.map((l) => l.textContent)).toEqual(["Controller 1", "Controller 2"]);
    const strips = [...card.shadowRoot!.querySelectorAll(".strip")].map((strip) =>
      [...strip.querySelectorAll<HTMLElement>(".output")].map((o) => o.title),
    );
    expect(strips).toEqual([["Output 2: Kitchen", "Output 4: Kitchen"], ["Output 2: Attic"]]);

    // A room that does not say which controller it is on could be on either: no strips.
    delete hass.entities["sensor.attic_controller"];
    hass.entities = { ...hass.entities };
    expect($(await mount(hass), ".strips")).toBeNull();
  });

  it("formats numbers the way the user's profile says", async () => {
    const hass = makeHass();
    hass.locale = { language: "en", number_format: "decimal_comma" };
    expect(text(await mount(hass), ".current")).toBe("21,4°");
    hass.locale = { language: "da", number_format: "comma_decimal" };
    expect(text(await mount({ ...hass }), ".current")).toBe("21.4°");
    hass.locale = { language: "da", number_format: "language" };
    expect(text(await mount({ ...hass }), ".current")).toBe("21,4°");
  });

  it("sends a burst of setpoint taps as one write", async () => {
    const hass = makeHass();
    const card = await mount(hass);
    const [minus, plus] = stepperButtons(card);
    plus.click();
    plus.click();
    plus.click();
    plus.click();
    minus.click(); // 21.5 + 4 steps - 1 step
    await card.updateComplete;
    expect(text(card, ".target")).toBe("23.0°");
    expect($(card, ".stepper")!.classList.contains("pending")).toBe(true);
    expect(hass.callService).not.toHaveBeenCalled();
    vi.advanceTimersByTime(800);
    expect(hass.callService).toHaveBeenCalledTimes(1);
    expect(hass.callService).toHaveBeenCalledWith("climate", "set_temperature", {
      entity_id: "climate.kitchen",
      temperature: 23,
    });
  });

  it("clamps the setpoint to the room's limits and skips a write that changes nothing", async () => {
    const hass = makeHass();
    hass.states["climate.kitchen"].attributes.max_temp = 22;
    const card = await mount(hass);
    const [minus, plus] = stepperButtons(card);
    plus.click();
    plus.click(); // 22, then already at the limit
    await card.updateComplete;
    expect(text(card, ".target")).toBe("22.0°");
    minus.click(); // back to the 21.5 the room reports
    await card.updateComplete;
    expect($(card, ".stepper")!.classList.contains("pending")).toBe(false);
    vi.advanceTimersByTime(800);
    expect(hass.callService).not.toHaveBeenCalled();
  });

  it("keeps a sent setpoint on screen until the room reports a new target", async () => {
    const hass = makeHass();
    const card = await mount(hass);
    stepperButtons(card)[1].click();
    vi.advanceTimersByTime(800);
    await card.updateComplete;
    expect(text(card, ".target")).toBe("22.0°");
    // The controller clamped it: the card shows what the room now reports.
    const states = { ...hass.states };
    states["climate.kitchen"] = {
      ...states["climate.kitchen"],
      attributes: { ...states["climate.kitchen"].attributes, temperature: 21 },
    };
    card.hass = { ...hass, states };
    await card.updateComplete;
    expect(text(card, ".target")).toBe("21.0°");
    expect($(card, ".stepper")!.classList.contains("pending")).toBe(false);
  });

  it("gives up on a setpoint the room never confirms, or that fails", async () => {
    const hass = makeHass();
    const card = await mount(hass);
    stepperButtons(card)[1].click();
    vi.advanceTimersByTime(800 + 6000);
    await card.updateComplete;
    expect(text(card, ".target")).toBe("21.5°");

    const failing = makeHass();
    failing.callService = vi.fn(async () => Promise.reject(new Error("nope")));
    const other = await mount(failing);
    stepperButtons(other)[1].click();
    await vi.advanceTimersByTimeAsync(800);
    await other.updateComplete;
    expect(text(other, ".target")).toBe("21.5°");
  });

  it("stops the stepper one step above the room's minimum, which means off", async () => {
    const hass = makeHass();
    hass.states["climate.kitchen"].attributes.temperature = 6;
    const card = await mount(hass);
    const [minus] = stepperButtons(card);
    minus.click();
    minus.click();
    minus.click();
    vi.advanceTimersByTime(800);
    expect(hass.callService).toHaveBeenCalledTimes(1);
    expect(hass.callService).toHaveBeenCalledWith("climate", "set_temperature", {
      entity_id: "climate.kitchen",
      temperature: 5.5,
    });
  });

  it("drops a waiting setpoint when the room was turned off or the link went down", async () => {
    const hass = makeHass();
    const card = await mount(hass);
    const change = (entityId: string, state: string) => {
      const states = { ...card.hass!.states, [entityId]: { ...card.hass!.states[entityId], state } };
      card.hass = { ...card.hass!, states };
    };
    stepperButtons(card)[1].click();
    change("climate.kitchen", "off");
    vi.advanceTimersByTime(800);
    change("climate.kitchen", "heat");
    await card.updateComplete;
    stepperButtons(card)[1].click();
    change("binary_sensor.danfoss_icon_connection", "off");
    vi.advanceTimersByTime(800);
    await card.updateComplete;
    expect(hass.callService).not.toHaveBeenCalled();
    expect(text(card, ".target")).toBe("21.5°");
  });

  it("turns an off room on from the compact layout", async () => {
    const hass = makeHass({ "climate.kitchen": { state: "off" } });
    const card = await mount(hass, { show_presets: false });
    $(card, "button.stepper.off")!.click();
    expect(hass.callService).toHaveBeenCalledWith("climate", "set_hvac_mode", {
      entity_id: "climate.kitchen",
      hvac_mode: "heat",
    });
  });

  it("does not step from an unknown setpoint", async () => {
    const hass = makeHass();
    hass.states["climate.kitchen"].attributes.temperature = null;
    const card = await mount(hass);
    const [minus, plus] = stepperButtons(card);
    expect(text(card, ".target")).toBe("–");
    expect(plus.hasAttribute("disabled")).toBe(true);
    // Even if a click got through, nothing may be written: the room minimum means "off".
    (card as any)._step("climate.kitchen", 1);
    minus.click();
    vi.advanceTimersByTime(800);
    expect(hass.callService).not.toHaveBeenCalled();
  });

  it("sends a waiting setpoint before a mode change, and when the card goes away", async () => {
    const hass = makeHass();
    const card = await mount(hass);
    stepperButtons(card)[1].click();
    $(card, ".chips .chip.off")!.click();
    expect(vi.mocked(hass.callService).mock.calls.map((c) => c[1])).toEqual([
      "set_temperature",
      "set_hvac_mode",
    ]);
    stepperButtons(card)[1].click();
    $(card, ".all-rooms .chip.away")!.click();
    expect(vi.mocked(hass.callService).mock.calls.map((c) => c[1]).slice(2)).toEqual([
      "set_temperature",
      "select_option",
    ]);
    vi.advanceTimersByTime(800);
    expect(hass.callService).toHaveBeenCalledTimes(4);

    const leaving = makeHass();
    const gone = await mount(leaving);
    stepperButtons(gone)[1].click();
    gone.remove();
    expect(leaving.callService).toHaveBeenCalledWith("climate", "set_temperature", {
      entity_id: "climate.kitchen",
      temperature: 22,
    });
  });

  it("drives presets, power and All Rooms Mode", async () => {
    const hass = makeHass();
    const card = await mount(hass);
    $(card, ".chips .chip.sleep")!.click();
    expect(hass.callService).toHaveBeenLastCalledWith("climate", "set_preset_mode", {
      entity_id: "climate.kitchen",
      preset_mode: "sleep",
    });
    $(card, ".chips .chip.off")!.click();
    expect(hass.callService).toHaveBeenLastCalledWith("climate", "set_hvac_mode", {
      entity_id: "climate.kitchen",
      hvac_mode: "off",
    });
    $(card, ".all-rooms .chip.away")!.click();
    expect(hass.callService).toHaveBeenLastCalledWith("select", "select_option", {
      entity_id: "select.danfoss_icon_all_rooms_mode",
      option: "Away",
    });
  });

  it("shows an off room as heating when the controller heats it against frost", async () => {
    const idle = makeHass({ "climate.kitchen": { state: "off" } });
    idle.states["climate.kitchen"].attributes.hvac_action = "idle";
    const quiet = await mount(idle);
    expect($(quiet, ".room")!.classList.contains("off")).toBe(true);
    expect($(quiet, ".strip .output")!.classList.contains("off")).toBe(true);

    // makeHass reports hvac_action "heating".
    const card = await mount(makeHass({ "climate.kitchen": { state: "off" } }));
    expect($(card, ".room")!.classList.contains("heating")).toBe(true);
    expect($(card, ".strip .output")!.classList.contains("heating")).toBe(true);
    expect(text(card, ".stepper")).toBe("Off");
  });

  it("shows an off room without a stepper and offers to turn it on", async () => {
    const hass = makeHass({ "climate.kitchen": { state: "off" } });
    const card = await mount(hass);
    expect(text(card, ".stepper")).toBe("Off");
    expect($(card, ".chips .chip.home")!.classList.contains("active")).toBe(false);
    $(card, ".chips .chip.off")!.click();
    expect(hass.callService).toHaveBeenLastCalledWith("climate", "set_hvac_mode", {
      entity_id: "climate.kitchen",
      hvac_mode: "heat",
    });
  });

  it("warns when the controller link is down", async () => {
    const card = await mount(
      makeHass({ "binary_sensor.danfoss_icon_connection": { state: "off" } }),
    );
    expect(text(card, ".alert")).toBe("No connection to the controller");
    expect($(card, ".rooms")!.classList.contains("stale")).toBe(true);
    // Nothing can be written through a dead link.
    const controls = card.shadowRoot!.querySelectorAll(".chip, .stepper button");
    expect(controls.length).toBeGreaterThan(0);
    expect([...controls].every((c) => c.hasAttribute("disabled"))).toBe(true);
    // The room itself can still be opened.
    expect($(card, ".main")!.hasAttribute("disabled")).toBe(false);
  });

  it("opens more-info when a room is tapped", async () => {
    const card = await mount(makeHass());
    const seen = vi.fn();
    card.addEventListener("hass-more-info", (ev) => seen((ev as CustomEvent).detail));
    $(card, ".main")!.click();
    expect(seen).toHaveBeenCalledWith({ entityId: "climate.kitchen" });
  });

  it("asks for a device when none is configured", async () => {
    const card = await mount(makeHass(), { device: undefined });
    expect(text(card, ".empty")).toBe("Pick the Danfoss Icon device in the card editor.");
  });

  it("names a room on the node itself by its own name", async () => {
    const hass = makeHass();
    hass.devices = { node: { id: "node", name: "Danfoss Icon" } };
    for (const entry of Object.values(hass.entities)) entry.device_id = "node";
    hass.formatEntityName = vi.fn(() => "Køkken");
    const card = await mount(hass, { entities: ["climate.kitchen"] });
    expect(text(card, ".name-text")).toBe("Køkken");
    expect(hass.formatEntityName).toHaveBeenCalledWith(hass.states["climate.kitchen"], [
      { type: "entity" },
    ]);
  });

  it("draws a room's last 24 hours from the history, and keeps it up from the live state", async () => {
    const hass = makeHass({ "climate.kitchen": { attributes: { hvac_action: "idle" } } });
    const now = Date.now() / 1000;
    const record = (hoursAgo: number, hvac_action: string) => ({
      s: "heat",
      a: { hvac_action },
      lu: now - hoursAgo * 3600,
    });
    hass.callWS = vi.fn(async () => ({
      "climate.kitchen": [record(30, "idle"), record(18, "heating"), record(12, "idle")],
    })) as HomeAssistant["callWS"];
    const card = await mount(hass, { show_history: true });
    expect(hass.callWS).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "history/history_during_period",
        entity_ids: ["climate.kitchen"],
        no_attributes: false,
      }),
    );
    await vi.advanceTimersByTimeAsync(0);
    await card.updateComplete;
    const kinds = () =>
      [...card.shadowRoot!.querySelectorAll(".room .segment")].map((s) => s.classList[1]);
    expect(kinds()).toEqual(["idle", "heating", "idle"]);
    expect($(card, ".room .segment.heating")!.getAttribute("style")).toBe(
      "left:25.00%;width:25.00%",
    );
    expect($(card, "button.history")!.title).toBe("Heating 25% of the last 24 hours");
    expect($(card, "button.history .hours")).not.toBeNull();

    // The room starts heating: the strip follows without another fetch, at its next redraw.
    const next = makeHass();
    card.hass = { ...next, entities: hass.entities, devices: hass.devices };
    await card.updateComplete;
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    await card.updateComplete;
    expect(kinds()).toEqual(["idle", "heating", "idle", "heating"]);
    expect(hass.callWS).toHaveBeenCalledTimes(1);
  });

  it("opens a room's history up into a temperature graph, and closes it again", async () => {
    const hass = makeHass();
    const now = Date.now() / 1000;
    hass.callWS = vi.fn(async () => ({
      "climate.kitchen": [
        { s: "heat", a: { hvac_action: "idle", current_temperature: 20 }, lu: now - 12 * 3600 },
      ],
    })) as HomeAssistant["callWS"];
    const card = await mount(hass, { show_history: true });
    await vi.advanceTimersByTimeAsync(0);
    await card.updateComplete;
    expect($(card, ".graph")).toBeNull();
    $(card, "button.history")!.click();
    await card.updateComplete;
    expect($(card, "button.history")!.getAttribute("aria-expanded")).toBe("true");
    expect($(card, ".room .track")).toBeNull();
    expect($(card, ".graph .known")!.getAttribute("d")).toBe("M500,0H1000V100H500Z");
    // From 20 degrees then to the 21.4 the room has now, on a scale of two degrees around
    // those and its 21.5 setpoint.
    expect($(card, ".graph .current")!.getAttribute("d")).toBe("M500,81.5L1000,22.7H1000");
    expect(text(card, ".caption span")).toBe("Heating 0% of the last 24 hours");
    expect(text(card, ".caption span + span")).toBe("20.0° – 21.4°");
    $(card, "button.history")!.click();
    await card.updateComplete;
    expect($(card, ".graph")).toBeNull();
    expect($(card, ".room .track")).not.toBeNull();
  });

  const idleDay = () =>
    vi.fn(async () => ({
      "climate.kitchen": [
        { s: "heat", a: { hvac_action: "idle" }, lu: Date.now() / 1000 - 30 * 3600 },
      ],
    })) as HomeAssistant["callWS"];
  const settle = async (card: DanfossIconCard) => {
    await vi.advanceTimersByTimeAsync(0);
    await card.updateComplete;
  };

  it("fetches the history again when it may have missed something", async () => {
    const hass = makeHass();
    hass.callWS = idleDay();
    const card = await mount(hass, { show_history: true });
    await settle(card);
    expect(hass.callWS).toHaveBeenCalledTimes(1);

    // The connection to Home Assistant was down for a while.
    card.hass = { ...hass, connected: false };
    await card.updateComplete;
    card.hass = { ...hass, connected: true };
    await settle(card);
    expect(hass.callWS).toHaveBeenCalledTimes(2);

    // The card was taken off the page and put back, with nothing changed meanwhile.
    card.remove();
    await card.updateComplete;
    expect($(card, "button.history")).toBeNull();
    document.body.append(card);
    await card.updateComplete;
    await settle(card);
    expect(hass.callWS).toHaveBeenCalledTimes(3);
    expect($(card, "button.history")).not.toBeNull();

    // The tab was hidden long enough for Home Assistant to drop its connection.
    const visibility = vi.spyOn(document, "visibilityState", "get");
    visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(60 * 1000);
    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await settle(card);
    expect(hass.callWS).toHaveBeenCalledTimes(3);
    visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(4 * 60 * 1000 + 1);
    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await settle(card);
    expect(hass.callWS).toHaveBeenCalledTimes(4);
    visibility.mockRestore();
  });

  it("asks for the history of rooms that exist only, and tells an unknown share apart", async () => {
    const hass = makeHass({ "climate.kitchen": { attributes: { hvac_action: "heating" } } });
    // Only the last 12 hours are on record, all of them heating.
    hass.callWS = vi.fn(async () => ({
      "climate.kitchen": [
        { s: "heat", a: { hvac_action: "heating" }, lu: Date.now() / 1000 - 12 * 3600 },
      ],
    })) as HomeAssistant["callWS"];
    const card = await mount(hass, {
      show_history: true,
      entities: ["climate.kitchen", "climate.Living Room"],
    });
    await settle(card);
    expect(hass.callWS).toHaveBeenCalledWith(
      expect.objectContaining({ entity_ids: ["climate.kitchen"] }),
    );
    expect($(card, "button.history")!.title).toBe("Heating 50% of the last 24 hours");
  });

  it("gives up on a history that never answers", async () => {
    const hass = makeHass();
    hass.callWS = vi.fn(async () => {
      throw new Error("unknown command");
    }) as HomeAssistant["callWS"];
    const card = await mount(hass, { show_history: true });
    await settle(card);
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    await settle(card);
    expect(hass.callWS).toHaveBeenCalledTimes(4);
  });

  it("tries a failed history fetch again later", async () => {
    const hass = makeHass();
    const working = idleDay();
    let starting = true;
    hass.callWS = vi.fn(async (message) => {
      if (starting) throw new Error("not ready");
      return working(message);
    }) as HomeAssistant["callWS"];
    const card = await mount(hass, { show_history: true });
    await settle(card);
    expect($(card, "button.history")).toBeNull();
    starting = false;
    // Not on every update of the card, but at the next redraw.
    card.requestUpdate();
    await settle(card);
    expect(hass.callWS).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    await settle(card);
    expect(hass.callWS).toHaveBeenCalledTimes(2);
    expect($(card, "button.history")).not.toBeNull();
  });

  it("names what the room did most, and uses the user's clock on the axis", async () => {
    const hass = makeHass({ "climate.kitchen": { attributes: { hvac_action: "idle" } } });
    hass.locale = { language: "en", time_format: "24" };
    const now = Date.now() / 1000;
    const at = (hoursAgo: number, hvac_action: string) => ({
      s: "heat",
      a: { hvac_action },
      lu: now - hoursAgo * 3600,
    });
    hass.callWS = vi.fn(async () => ({
      "climate.kitchen": [at(30, "idle"), at(12, "cooling"), at(6, "heating"), at(3, "idle")],
    })) as HomeAssistant["callWS"];
    const card = await mount(hass, { show_history: true });
    await settle(card);
    expect($(card, "button.history")!.title).toBe("Cooling 25% of the last 24 hours");
    const hours = [...card.shadowRoot!.querySelectorAll(".hour")].map((h) => h.textContent);
    expect(hours.length).toBeGreaterThan(2);
    expect(hours.join()).not.toMatch(/AM|PM/);

    // In the server's time zone, for a user who has chosen that: other hours, or other places.
    const places = () =>
      [...card.shadowRoot!.querySelectorAll<HTMLElement>(".hour")].map((h) => h.style.left);
    const local = places();
    vi.advanceTimersByTime(60 * 1000);
    card.hass = {
      ...hass,
      locale: { language: "en", time_format: "24", time_zone: "server" },
      config: { time_zone: "Asia/Kathmandu" },
    };
    await card.updateComplete;
    expect(places()).not.toEqual(local);

    // The clock stays with the graph when the strip is opened.
    $(card, "button.history")!.click();
    await card.updateComplete;
    expect($(card, ".graph + .hours")).not.toBeNull();
  });

  it("shows no history when it is off, or when there is none to get", async () => {
    const off = makeHass();
    await mount(off);
    expect(off.callWS).not.toHaveBeenCalled();

    const failing = makeHass();
    failing.callWS = vi.fn(async () => {
      throw new Error("unknown command");
    }) as HomeAssistant["callWS"];
    const card = await mount(failing, { show_history: true });
    await vi.advanceTimersByTimeAsync(0);
    await card.updateComplete;
    expect($(card, ".history")).toBeNull();
    expect($(card, ".room")).not.toBeNull();
  });

  it("describes its editor as a form, and keeps named rooms in YAML", () => {
    const form = DanfossIconCard.getConfigForm();
    const names = form.schema.flatMap((f: any) => (f.schema ?? [f]).map((g: any) => g.name));
    expect(names).toEqual([
      "device",
      "title",
      "entities",
      "show_all_rooms_mode",
      "show_presets",
      "show_floor",
      "show_outputs",
      "show_history",
      "low_battery",
    ]);
    for (const name of names) {
      expect(form.computeLabel({ name })).toBeTruthy();
    }
    const type = "custom:danfoss-icon-card";
    expect(() => form.assertConfig({ type, entities: ["climate.kitchen"] })).not.toThrow();
    expect(() =>
      form.assertConfig({ type, entities: [{ entity: "climate.kitchen", name: "K" }] }),
    ).toThrow(/YAML/);
  });

  it("registers for the card picker and suggests itself for the system's entities", () => {
    const entry = (window as any).customCards.find((c: any) => c.type === "danfoss-icon-card");
    expect(entry).toMatchObject({ name: "Danfoss Icon Card", preview: true });
    const hass = makeHass();
    hass.entities["light.desk"] = { entity_id: "light.desk", device_id: "other" };
    expect(entry.getEntitySuggestion(hass, "climate.kitchen").config).toMatchObject({
      type: "custom:danfoss-icon-card",
      device: "node",
    });
    expect(entry.getEntitySuggestion(hass, "light.desk")).toBeNull();
    // A thermostat of another integration, reached through the node's Bluetooth proxy.
    hass.devices.trv = { id: "trv", via_device_id: "node" };
    hass.entities["climate.trv"] = { entity_id: "climate.trv", device_id: "trv", platform: "eq3" };
    hass.entities["select.danfoss_icon_all_rooms_mode"].platform = "esphome";
    expect(entry.getEntitySuggestion(hass, "climate.trv")).toBeNull();
    // The defaults are written out, so the editor's toggles show what the card does.
    expect(DanfossIconCard.getStubConfig(hass)).toMatchObject({
      device: "node",
      show_presets: true,
      show_outputs: false,
    });
  });

  it("rejects entities that are not climate entities", () => {
    const card = document.createElement("danfoss-icon-card") as DanfossIconCard;
    expect(() =>
      card.setConfig({ type: "custom:danfoss-icon-card", entities: ["sensor.kitchen_battery"] }),
    ).toThrow(/climate/);
  });
});
