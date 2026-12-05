// Finds the Danfoss Icon entities from Home Assistant's device and entity registries.
//
// The danfoss_icon ESPHome component gives its entities no machine-readable role, so they are
// recognised by the entity ids Home Assistant derives from the names the component assigns:
// a room's climate entity is `climate.<base>` and its companions are `<domain>.<base>_<suffix>`
// (`sensor.<base>_battery`, `binary_sensor.<base>_problem`, ...). This holds for both layouts the
// component supports: rooms as sub-devices of the node, and rooms as name-prefixed entities on the
// node itself. Renaming an entity id breaks the match for that entity; the card then simply omits
// what it cannot find.
//
// The component's example config makes a room's sub-device a child of the node
// (`parent_device_id`) and a secondary controller's sub-device one reached via the node
// (`via_device_id`); either relation makes a device part of the system. Other integrations use
// `via_device_id` too (a Bluetooth thermostat reached through the node's Bluetooth proxy is "via"
// the node), so only entities provided by the node's own integration are taken.

import type {
  Alarm,
  CardConfig,
  DeviceRegistryEntry,
  HomeAssistant,
  Room,
  System,
} from "./types";

type Registries = Pick<HomeAssistant, "entities" | "devices">;

type RoomRole = Exclude<keyof Room, "climate" | "name">;

const ROOM_ROLES: Record<RoomRole, [domain: string, suffix: string]> = {
  floor: ["sensor", "floor"],
  floorMode: ["sensor", "floor_sensor_mode"],
  roomTemperature: ["sensor", "room_temperature"],
  battery: ["sensor", "battery"],
  problem: ["binary_sensor", "problem"],
  fault: ["sensor", "fault"],
  outputs: ["sensor", "outputs"],
  controller: ["sensor", "controller"],
};

const domainOf = (entityId: string) => entityId.slice(0, entityId.indexOf("."));
const objectIdOf = (entityId: string) => entityId.slice(entityId.indexOf(".") + 1);
// Ends with the suffix, allowing for the `_2` Home Assistant appends when an id is already taken.
const hasSuffix = (entityId: string, suffix: string) =>
  new RegExp(`(^|_)${suffix}(_\\d+)?$`).test(objectIdOf(entityId));

export const deviceName = (device?: DeviceRegistryEntry) =>
  device?.name_by_user || device?.name || undefined;

/** The device this one is a part of, or is reached through. */
export const parentOf = (device?: DeviceRegistryEntry) =>
  device?.parent_device_id || device?.via_device_id || undefined;

function entitiesByDevice(hass: Registries): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const entry of Object.values(hass.entities)) {
    if (!entry.device_id) continue;
    const list = map.get(entry.device_id);
    if (list) list.push(entry.entity_id);
    else map.set(entry.device_id, [entry.entity_id]);
  }
  return map;
}

const ROOM_ONLY = ["battery", "outputs", "room_temperature", "setpoint", "model"];

function platformOf(hass: Registries, entities: string[]): string | undefined {
  const marker = entities.find(
    (e) =>
      (domainOf(e) === "select" && hasSuffix(e, "all_rooms_mode")) ||
      (domainOf(e) === "binary_sensor" && hasSuffix(e, "connection")),
  );
  return marker ? hass.entities[marker]?.platform : undefined;
}

/** Whether the entity and the node it belongs to (if known) come from the same integration. */
export function sameIntegrationAsNode(hass: Registries, node: string, entityId: string) {
  const entities = Object.values(hass.entities)
    .filter((e) => e.device_id === node)
    .map((e) => e.entity_id);
  const platform = platformOf(hass, entities);
  const other = hass.entities[entityId]?.platform;
  return !platform || !other || other === platform;
}

/** Device ids of the nodes running the component: those with an "All Rooms Mode" select. */
export function findControllers(hass: Registries): string[] {
  const found = new Set<string>();
  for (const entry of Object.values(hass.entities)) {
    if (
      entry.device_id &&
      domainOf(entry.entity_id) === "select" &&
      hasSuffix(entry.entity_id, "all_rooms_mode")
    ) {
      found.add(entry.device_id);
    }
  }
  return [...found];
}

export function discover(hass: Registries, config: CardConfig): System {
  const byDevice = entitiesByDevice(hass);
  const configured = (config.entities ?? []).map((e) =>
    typeof e === "string" ? { entity: e } : e,
  );

  // The node device: configured, or else derived from the first listed room.
  let deviceId = config.device;
  if (!deviceId && configured.length) {
    const roomDevice = hass.entities[configured[0].entity]?.device_id;
    if (roomDevice) deviceId = parentOf(hass.devices[roomDevice]) || roomDevice;
  }
  const hasModeSelect = (id: string) =>
    (byDevice.get(id) ?? []).some(
      (e) => domainOf(e) === "select" && hasSuffix(e, "all_rooms_mode"),
    );
  // A room's sub-device was picked instead of the node: use the node it is a part of.
  const pickedParent = deviceId ? hass.devices[deviceId]?.parent_device_id : undefined;
  if (deviceId && pickedParent && !hasModeSelect(deviceId)) deviceId = pickedParent;

  const childIds = deviceId
    ? Object.values(hass.devices)
        .filter((d) => parentOf(d) === deviceId)
        .map((d) => d.id)
    : [];
  const systemDevices = deviceId ? [deviceId, ...childIds] : [];

  // The integration behind the node (ESPHome), taken from one of the component's own entities.
  // Other integrations can add entities to the node's device too (a router's device tracker).
  const platform = deviceId ? platformOf(hass, byDevice.get(deviceId) ?? []) : undefined;
  const sameIntegration = (entityId: string) => {
    const other = hass.entities[entityId]?.platform;
    return !platform || !other || other === platform;
  };

  const climatesOn = (id: string) =>
    (byDevice.get(id) ?? []).filter((e) => domainOf(e) === "climate");

  let roomSpecs: { entity: string; name?: string }[];
  if (configured.length) {
    roomSpecs = configured;
  } else {
    roomSpecs = systemDevices
      .flatMap(climatesOn)
      .filter((e) => !hass.entities[e]?.hidden && sameIntegration(e))
      .sort((a, b) => a.localeCompare(b))
      .map((entity) => ({ entity }));
  }

  const claimed = new Set<string>();
  const toRoom = ({ entity, name }: { entity: string; name?: string }): Room => {
    const room: Room = { climate: entity, name };
    const roomDevice = hass.entities[entity]?.device_id;
    if (!roomDevice) return room;
    const siblings = byDevice.get(roomDevice) ?? [];
    // A sub-device holding one room: every entity on it belongs to that room.
    const ownDevice =
      !!parentOf(hass.devices[roomDevice]) && climatesOn(roomDevice).length === 1;
    if (ownDevice && !room.name) room.name = deviceName(hass.devices[roomDevice]);
    const base = objectIdOf(entity);
    for (const [role, [domain, suffix]] of Object.entries(ROOM_ROLES) as [
      RoomRole,
      [string, string],
    ][]) {
      const candidates = siblings.filter((e) => domainOf(e) === domain);
      const exact = `${domain}.${base}_${suffix}`;
      const match = candidates.includes(exact)
        ? exact
        : ownDevice
          ? candidates.find((e) => hasSuffix(e, suffix))
          : undefined;
      if (match) {
        room[role] = match;
        claimed.add(match);
      }
    }
    return room;
  };
  const rooms = roomSpecs.map(toRoom);
  // Rooms the card does not show (hidden, or not listed) still own their entities: match them
  // too, so that their Problem sensors are not taken for a controller's below.
  const shown = new Set(roomSpecs.map((spec) => spec.entity));
  for (const entity of systemDevices.flatMap(climatesOn)) {
    if (!shown.has(entity)) toRoom({ entity });
  }

  const system: System = {
    deviceId,
    deviceName: deviceId ? deviceName(hass.devices[deviceId]) : undefined,
    rooms,
    alarms: [],
  };
  if (!deviceId) return system;

  const own = byDevice.get(deviceId) ?? [];
  system.allRoomsMode = own.find(
    (e) => domainOf(e) === "select" && hasSuffix(e, "all_rooms_mode"),
  );
  system.connection = own.find(
    (e) => domainOf(e) === "binary_sensor" && hasSuffix(e, "connection"),
  );

  // Whatever Problem sensors the rooms did not claim belong to the controllers: the primary on
  // the node, secondaries either on the node (name-prefixed) or on their own sub-devices. A
  // Problem that sits next to entities only a room has (a battery, outputs, ...) is a room's all
  // the same, even when its climate entity is disabled or renamed and so claimed nothing.
  for (const id of systemDevices) {
    const entities = byDevice.get(id) ?? [];
    const roomDevice =
      id !== deviceId &&
      (climatesOn(id).length > 0 ||
        entities.some((e) => ROOM_ONLY.some((suffix) => hasSuffix(e, suffix))));
    if (roomDevice) continue;
    for (const problem of entities) {
      if (
        domainOf(problem) !== "binary_sensor" ||
        !hasSuffix(problem, "problem") ||
        claimed.has(problem) ||
        !sameIntegration(problem)
      ) {
        continue;
      }
      const stem = objectIdOf(problem).replace(/_?problem(_\d+)?$/, "");
      const sibling = (suffix: string) =>
        entities.find((e) =>
          new RegExp(`^${stem ? `${stem}_` : ""}${suffix}(_\\d+)?$`).test(objectIdOf(e)),
        );
      if (ROOM_ONLY.some(sibling)) continue;
      const alarm: Alarm = { problem };
      const fault = sibling("fault");
      if (fault && domainOf(fault) === "sensor") alarm.fault = fault;
      system.alarms.push(alarm);
    }
  }
  return system;
}

/** Every entity the card renders from, for change detection. */
export function systemEntityIds(system: System): string[] {
  const ids: (string | undefined)[] = [system.allRoomsMode, system.connection];
  for (const alarm of system.alarms) ids.push(alarm.problem, alarm.fault);
  for (const room of system.rooms) {
    ids.push(
      room.climate,
      room.floor,
      room.floorMode,
      room.roomTemperature,
      room.battery,
      room.problem,
      room.fault,
      room.outputs,
      room.controller,
    );
  }
  return ids.filter((id): id is string => !!id);
}
