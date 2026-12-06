import type { HomeAssistant } from "./types";

const en = {
  home: "Home",
  away: "Away",
  sleep: "Sleep",
  off: "Off",
  mixed: "Mixed",
  all_rooms: "All rooms",
  floor: "Floor",
  air: "Air",
  outputs: "Outputs",
  output: "Output",
  controller: "Controller",
  low_battery: "Low battery",
  problem: "Problem",
  controller_offline: "No connection to the controller",
  controller_problem: "Controller fault",
  turn_on: "Turn on",
  turn_off: "Turn off",
  increase: "Increase setpoint",
  decrease: "Decrease setpoint",
  no_device: "Pick the Danfoss Icon device in the card editor.",
  no_rooms: "No rooms found on this device.",
  unavailable: "Unavailable",
  heating_share: "Heating {share} of the last 24 hours",
  cooling_share: "Cooling {share} of the last 24 hours",
  "editor.device": "Danfoss Icon device",
  "editor.title": "Title (leave empty for the device name)",
  "editor.entities": "Rooms (optional: replaces auto-discovery, sets the order)",
  "editor.show_all_rooms_mode": "All Rooms Mode buttons",
  "editor.show_presets": "Preset buttons per room",
  "editor.show_floor": "Floor temperature",
  "editor.show_outputs": "Outputs",
  "editor.show_history": "Last 24 hours of heating",
  "editor.low_battery": "Low-battery threshold",
  "editor.yaml_entities": "Rooms with custom names can only be edited as YAML.",
};

type Key = keyof typeof en;

const da: Partial<Record<Key, string>> = {
  home: "Hjemme",
  away: "Ude",
  sleep: "Nat",
  off: "Slukket",
  mixed: "Blandet",
  all_rooms: "Alle rum",
  floor: "Gulv",
  air: "Luft",
  outputs: "Udgange",
  output: "Udgang",
  controller: "Controller",
  low_battery: "Lavt batteri",
  problem: "Fejl",
  controller_offline: "Ingen forbindelse til controlleren",
  controller_problem: "Fejl på controlleren",
  turn_on: "Tænd",
  turn_off: "Sluk",
  increase: "Hæv setpunkt",
  decrease: "Sænk setpunkt",
  no_device: "Vælg Danfoss Icon-enheden i korteditoren.",
  no_rooms: "Ingen rum fundet på denne enhed.",
  unavailable: "Utilgængelig",
  heating_share: "Varme {share} af de seneste 24 timer",
  cooling_share: "Køling {share} af de seneste 24 timer",
  "editor.device": "Danfoss Icon-enhed",
  "editor.title": "Titel (tom = enhedens navn)",
  "editor.entities": "Rum (valgfrit: erstatter automatisk søgning, bestemmer rækkefølgen)",
  "editor.show_all_rooms_mode": "Knapper til Alle rum",
  "editor.show_presets": "Forvalgsknapper pr. rum",
  "editor.show_floor": "Gulvtemperatur",
  "editor.show_outputs": "Udgange",
  "editor.show_history": "Seneste 24 timers opvarmning",
  "editor.low_battery": "Grænse for lavt batteri",
  "editor.yaml_entities": "Rum med egne navne kan kun redigeres som YAML.",
};

const languages: Record<string, Partial<Record<Key, string>>> = { en, da };

export const languageOf = (hass?: HomeAssistant) =>
  hass?.locale?.language || hass?.language || "en";

// The user's number format setting (Profile → Number format), as a locale that formats that way.
const NUMBER_LOCALES: Record<string, string | undefined> = {
  comma_decimal: "en-US", // 1,234.5
  decimal_comma: "de", // 1.234,5
  space_comma: "fr", // 1 234,5
  quote_decimal: "de-CH", // 1'234.5
  none: "en-US",
  system: undefined, // the browser's own
};

/** The locale to format numbers in: the user's number format if set, else their language. */
export function numberLocale(hass?: HomeAssistant): string | undefined {
  const format = hass?.locale?.number_format;
  return format && format in NUMBER_LOCALES ? NUMBER_LOCALES[format] : languageOf(hass);
}

/** Look a string up by language code, for where no `hass` is at hand. */
export function localizeIn(lang: string, key: Key): string {
  return languages[lang]?.[key] ?? languages[lang.split("-")[0]]?.[key] ?? en[key];
}

export const localize = (hass: HomeAssistant | undefined, key: Key) =>
  localizeIn(languageOf(hass), key);

export type { Key as LocalizeKey };
