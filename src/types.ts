// The slice of Home Assistant's frontend API the card uses. Declared here rather than pulled from
// a types package: there is no maintained one, and the card only touches a few stable fields.

export interface HassEntity {
  entity_id: string;
  state: string;
  attributes: Record<string, any>;
}

export interface EntityRegistryEntry {
  entity_id: string;
  device_id?: string | null;
  /** The integration that provides the entity, such as "esphome". */
  platform?: string;
  hidden?: boolean;
}

export interface DeviceRegistryEntry {
  id: string;
  name?: string | null;
  name_by_user?: string | null;
  /** Set on a child device, a part of a larger device: a room's sub-device. */
  parent_device_id?: string | null;
  /** Set on a device reached through another one: a secondary controller's sub-device. */
  via_device_id?: string | null;
}

/** A part of a composed entity name, for `hass.formatEntityName`. */
export interface EntityNameItem {
  type: "entity" | "device" | "parent_device" | "area" | "floor";
}

export interface HomeAssistant {
  states: Record<string, HassEntity>;
  entities: Record<string, EntityRegistryEntry>;
  devices: Record<string, DeviceRegistryEntry>;
  language?: string;
  locale?: {
    language: string;
    number_format?: string;
    /** "12", "24", "language" or "system". */
    time_format?: string;
    /** "local" (the browser's) or "server" (`config.time_zone`). */
    time_zone?: string;
  };
  config?: { time_zone?: string };
  /** False while the connection to Home Assistant is down. */
  connected?: boolean;
  callService(
    domain: string,
    service: string,
    data?: Record<string, unknown>,
  ): Promise<unknown>;
  callWS<T>(message: { type: string; [key: string]: unknown }): Promise<T>;
  formatEntityName(stateObj: HassEntity, name?: EntityNameItem[] | string): string;
}

export interface RoomEntityConfig {
  entity: string;
  name?: string;
}

export interface CardConfig {
  type: string;
  /** Device id of the ESPHome node running the danfoss_icon component. */
  device?: string;
  /** Header text. Defaults to the device name; an empty string hides it. */
  title?: string;
  /** Room climate entities, in display order. Replaces auto-discovery when set. */
  entities?: (string | RoomEntityConfig)[];
  show_all_rooms_mode?: boolean;
  show_presets?: boolean;
  show_floor?: boolean;
  /** The controller's outputs, each lit while its room calls for heat. */
  show_outputs?: boolean;
  /** Each room's heating and cooling over the last 24 hours. Needs the recorder. */
  show_history?: boolean;
  /** Battery percentage at or below which a room shows a low-battery badge. */
  low_battery?: number;
}

/** A room: its climate entity plus whichever companion entities exist. */
export interface Room {
  climate: string;
  /** Name from the card config or the room's sub-device; otherwise taken from the entity. */
  name?: string;
  floor?: string;
  floorMode?: string;
  roomTemperature?: string;
  battery?: string;
  problem?: string;
  fault?: string;
  outputs?: string;
  /** Which controller the room is on. Only exists on a system with secondary controllers. */
  controller?: string;
}

/** A controller-level fault alarm (primary or secondary controller). */
export interface Alarm {
  problem: string;
  fault?: string;
}

export interface System {
  deviceId?: string;
  deviceName?: string;
  rooms: Room[];
  allRoomsMode?: string;
  connection?: string;
  alarms: Alarm[];
}
