import { describe, expect, it } from "vitest";
import { discover, findControllers, systemEntityIds } from "../src/discovery";
import type { DeviceRegistryEntry, EntityRegistryEntry } from "../src/types";

function registries(
  devices: DeviceRegistryEntry[],
  entities: Record<string, string[]>, // device id -> entity ids
) {
  const entityMap: Record<string, EntityRegistryEntry> = {};
  for (const [device_id, ids] of Object.entries(entities)) {
    for (const entity_id of ids) entityMap[entity_id] = { entity_id, device_id };
  }
  return {
    devices: Object.fromEntries(devices.map((d) => [d.id, d])),
    entities: entityMap,
  };
}

const NODE_ENTITIES = [
  "select.danfoss_icon_all_rooms_mode",
  "binary_sensor.danfoss_icon_connection",
  "binary_sensor.danfoss_icon_problem",
  "sensor.danfoss_icon_fault",
  "sensor.danfoss_icon_firmware_version",
  "button.danfoss_icon_discover_config",
];

// Rooms as sub-devices of the node: the layout of the component's example config.
const subDevices = registries(
  [
    { id: "node", name: "Danfoss Icon" },
    { id: "kitchen", name: "Kitchen", parent_device_id: "node" },
    { id: "bath", name: "Bathroom", name_by_user: "Bath", parent_device_id: "node" },
    // A secondary controller, reached via the node.
    { id: "upstairs", name: "Upstairs", via_device_id: "node" },
    { id: "other", name: "Some other device" },
  ],
  {
    node: NODE_ENTITIES,
    kitchen: [
      "climate.kitchen",
      "sensor.kitchen_room_temperature",
      "sensor.kitchen_setpoint",
      "sensor.kitchen_heating_demand",
      "sensor.kitchen_battery",
      "sensor.kitchen_outputs",
      "sensor.kitchen_fault",
      "binary_sensor.kitchen_problem",
      "number.kitchen_setpoint_min",
    ],
    bath: [
      "climate.bathroom",
      "sensor.bathroom_floor",
      "sensor.bathroom_floor_sensor_mode",
      "sensor.bathroom_room_temperature",
      "number.bathroom_floor_setpoint_min",
      // Renamed by the user: still found, because the sub-device holds only this room.
      "sensor.badevaerelse_battery",
    ],
    upstairs: ["binary_sensor.upstairs_problem", "sensor.upstairs_fault"],
    other: ["climate.heat_pump", "binary_sensor.heat_pump_problem"],
  },
);

// Rooms without sub-devices: everything on the node, prefixed with the room name.
const flat = registries([{ id: "node", name: "Danfoss Icon" }], {
  node: [
    ...NODE_ENTITIES,
    "climate.danfoss_icon_bath",
    "sensor.danfoss_icon_bath_battery",
    "sensor.danfoss_icon_bath_heating_demand",
    "binary_sensor.danfoss_icon_bath_problem",
    "sensor.danfoss_icon_bath_fault",
    "climate.danfoss_icon_bath_2",
    "sensor.danfoss_icon_bath_2_battery",
    "sensor.danfoss_icon_bath_2_heating_demand",
    "sensor.danfoss_icon_bath_2_floor",
    // A secondary controller's alarm, name-prefixed on the node.
    "binary_sensor.danfoss_icon_upstairs_problem",
    "sensor.danfoss_icon_upstairs_fault",
  ],
});

const config = (extra: object = {}) => ({ type: "custom:danfoss-icon-card", ...extra });

describe("findControllers", () => {
  it("finds the node by its All Rooms Mode select", () => {
    expect(findControllers(subDevices)).toEqual(["node"]);
    expect(findControllers(registries([{ id: "x" }], { x: ["climate.x"] }))).toEqual([]);
  });
});

describe("discover with rooms as sub-devices", () => {
  const system = discover(subDevices, config({ device: "node" }));

  it("finds the rooms of this node only, named after their devices", () => {
    expect(system.rooms.map((r) => [r.climate, r.name])).toEqual([
      ["climate.bathroom", "Bath"],
      ["climate.kitchen", "Kitchen"],
    ]);
  });

  it("maps each room's companion entities", () => {
    const [bath, kitchen] = system.rooms;
    expect(kitchen).toMatchObject({
      roomTemperature: "sensor.kitchen_room_temperature",
      battery: "sensor.kitchen_battery",
      outputs: "sensor.kitchen_outputs",
      fault: "sensor.kitchen_fault",
      problem: "binary_sensor.kitchen_problem",
    });
    expect(kitchen.floor).toBeUndefined();
    expect(bath).toMatchObject({
      floor: "sensor.bathroom_floor",
      floorMode: "sensor.bathroom_floor_sensor_mode",
      battery: "sensor.badevaerelse_battery",
    });
    expect(bath.problem).toBeUndefined();
  });

  it("finds the controller-level entities", () => {
    expect(system.deviceName).toBe("Danfoss Icon");
    expect(system.allRoomsMode).toBe("select.danfoss_icon_all_rooms_mode");
    expect(system.connection).toBe("binary_sensor.danfoss_icon_connection");
    expect(system.alarms).toEqual([
      { problem: "binary_sensor.danfoss_icon_problem", fault: "sensor.danfoss_icon_fault" },
      { problem: "binary_sensor.upstairs_problem", fault: "sensor.upstairs_fault" },
    ]);
  });

  it("does not take the Problem of a room it does not show for a controller's", () => {
    const listed = discover(subDevices, config({ entities: ["climate.bathroom"] }));
    const controllers = ["binary_sensor.danfoss_icon_problem", "binary_sensor.upstairs_problem"];
    expect(listed.alarms.map((a) => a.problem)).toEqual(controllers);
    const hidden = structuredClone(subDevices);
    hidden.entities["climate.kitchen"].hidden = true;
    const system = discover(hidden, config({ device: "node" }));
    expect(system.rooms.map((r) => r.climate)).toEqual(["climate.bathroom"]);
    expect(system.alarms.map((a) => a.problem)).toEqual(controllers);
  });

  it("uses the node when a room's sub-device is picked", () => {
    const system = discover(subDevices, config({ device: "kitchen" }));
    expect(system.deviceId).toBe("node");
    expect(system.rooms).toHaveLength(2);
  });

  it("accepts the _2 Home Assistant adds to an id that was taken", () => {
    const taken = structuredClone(subDevices);
    delete taken.entities["binary_sensor.kitchen_problem"];
    taken.entities["binary_sensor.kitchen_problem_2"] = {
      entity_id: "binary_sensor.kitchen_problem_2",
      device_id: "kitchen",
    };
    const kitchen = discover(taken, config({ device: "node" })).rooms[1];
    expect(kitchen.problem).toBe("binary_sensor.kitchen_problem_2");
    expect(kitchen.battery).toBe("sensor.kitchen_battery");
  });

  it("lists every entity it uses", () => {
    const used = new Set<string>([system.allRoomsMode!, system.connection!]);
    for (const alarm of system.alarms) used.add(alarm.problem).add(alarm.fault!);
    for (const room of system.rooms) {
      for (const [key, value] of Object.entries(room)) if (key !== "name") used.add(value);
    }
    expect(new Set(systemEntityIds(system))).toEqual(used);
    expect(used).toContain("sensor.bathroom_floor");
    expect(used).not.toContain("sensor.kitchen_setpoint");
    expect(used).not.toContain("sensor.kitchen_heating_demand");
  });

  it("keeps a room's Problem a room's when its climate entity is gone or renamed", () => {
    const disabled = structuredClone(subDevices);
    delete disabled.entities["climate.kitchen"];
    expect(discover(disabled, config({ device: "node" })).alarms.map((a) => a.problem)).toEqual([
      "binary_sensor.danfoss_icon_problem",
      "binary_sensor.upstairs_problem",
    ]);

    const renamed = structuredClone(flat);
    delete renamed.entities["climate.danfoss_icon_bath"];
    renamed.entities["climate.spa"] = { entity_id: "climate.spa", device_id: "node" };
    expect(discover(renamed, config({ device: "node" })).alarms.map((a) => a.problem)).toEqual([
      "binary_sensor.danfoss_icon_problem",
      "binary_sensor.danfoss_icon_upstairs_problem",
    ]);
  });

  it("finds a controller's Fault text when its id got a _2", () => {
    const taken = structuredClone(subDevices);
    delete taken.entities["sensor.upstairs_fault"];
    taken.entities["sensor.upstairs_fault_2"] = {
      entity_id: "sensor.upstairs_fault_2",
      device_id: "upstairs",
    };
    expect(discover(taken, config({ device: "node" })).alarms[1]).toEqual({
      problem: "binary_sensor.upstairs_problem",
      fault: "sensor.upstairs_fault_2",
    });
  });
});

describe("discover with rooms on the node", () => {
  const system = discover(flat, config({ device: "node" }));

  it("keeps rooms with a shared name prefix apart", () => {
    const [bath, bath2] = system.rooms;
    expect(bath.climate).toBe("climate.danfoss_icon_bath");
    expect(bath.battery).toBe("sensor.danfoss_icon_bath_battery");
    expect(bath.floor).toBeUndefined();
    expect(bath2.battery).toBe("sensor.danfoss_icon_bath_2_battery");
    expect(bath2.floor).toBe("sensor.danfoss_icon_bath_2_floor");
    // No fallback guessing on a shared device: room 2 has no Problem sensor of its own.
    expect(bath2.problem).toBeUndefined();
  });

  it("leaves unclaimed Problem sensors to the controllers", () => {
    expect(system.alarms).toEqual([
      { problem: "binary_sensor.danfoss_icon_problem", fault: "sensor.danfoss_icon_fault" },
      {
        problem: "binary_sensor.danfoss_icon_upstairs_problem",
        fault: "sensor.danfoss_icon_upstairs_fault",
      },
    ]);
  });
});

describe("discover with configured rooms", () => {
  it("keeps the given order and names, and derives the node from the first room", () => {
    const system = discover(
      subDevices,
      config({ entities: ["climate.kitchen", { entity: "climate.bathroom", name: "Spa" }] }),
    );
    expect(system.deviceId).toBe("node");
    expect(system.rooms.map((r) => [r.climate, r.name])).toEqual([
      ["climate.kitchen", "Kitchen"],
      ["climate.bathroom", "Spa"],
    ]);
    expect(system.allRoomsMode).toBe("select.danfoss_icon_all_rooms_mode");
  });

  it("copes with an entity that is not in the registry", () => {
    const system = discover(subDevices, config({ entities: ["climate.gone"] }));
    expect(system.rooms).toEqual([{ climate: "climate.gone", name: undefined }]);
    expect(system.deviceId).toBeUndefined();
  });
});

describe("discover next to another integration's devices", () => {
  const children = registries(
    [
      { id: "node", name: "Danfoss Icon" },
      { id: "kitchen", name: "Kitchen", parent_device_id: "node" },
      // A Bluetooth thermostat reached through the node's Bluetooth proxy: not a room.
      { id: "trv", name: "Radiator", via_device_id: "node" },
    ],
    {
      node: NODE_ENTITIES,
      kitchen: ["climate.kitchen", "sensor.kitchen_battery", "binary_sensor.kitchen_problem"],
      trv: ["climate.radiator", "binary_sensor.radiator_problem"],
    },
  );
  for (const entry of Object.values(children.entities)) {
    entry.platform = entry.device_id === "trv" ? "eq3btsmart" : "esphome";
  }

  it("skips devices that only reach Home Assistant through the node", () => {
    const system = discover(children, config({ device: "node" }));
    expect(system.rooms).toEqual([
      {
        climate: "climate.kitchen",
        name: "Kitchen",
        battery: "sensor.kitchen_battery",
        problem: "binary_sensor.kitchen_problem",
      },
    ]);
    expect(system.alarms.map((a) => a.problem)).toEqual(["binary_sensor.danfoss_icon_problem"]);
  });

  it("derives the node from a listed room", () => {
    expect(discover(children, config({ entities: ["climate.kitchen"] })).deviceId).toBe("node");
  });

  it("is not thrown by another integration's entity on the node itself", () => {
    // A router integration adds its device tracker to the node's device, and it is listed first.
    const shared = {
      devices: children.devices,
      entities: {
        "device_tracker.danfoss_icon": {
          entity_id: "device_tracker.danfoss_icon",
          device_id: "node",
          platform: "unifi",
        },
        ...children.entities,
      },
    };
    expect(discover(shared, config({ device: "node" })).rooms).toHaveLength(1);
  });
});

describe("discover without a device", () => {
  it("returns an empty system", () => {
    expect(discover(subDevices, config())).toEqual({
      deviceId: undefined,
      deviceName: undefined,
      rooms: [],
      alarms: [],
    });
  });
});
