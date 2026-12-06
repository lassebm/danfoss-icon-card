// A room's heating and cooling over time, as drawn on its history strip.

export type Activity = "heating" | "cooling" | "idle" | "unknown";

/** A state as Home Assistant's history API returns it: state, attributes, last updated (s). */
export interface HistoryState {
  s: string;
  a?: Record<string, unknown>;
  lu: number;
  lc?: number;
}

/** The room went over to this activity at this time (ms). */
export interface Change {
  time: number;
  activity: Activity;
}

/** A stretch of one activity; start and end are fractions of the window drawn. */
export interface Segment {
  start: number;
  end: number;
  activity: Activity;
}

/** What a climate entity was doing in a given state. "Off" counts as idle here. */
export function activityIn(state?: string, attributes?: Record<string, unknown>): Activity {
  if (!state || state === "unavailable" || state === "unknown") return "unknown";
  const action = attributes?.hvac_action;
  return action === "heating" || action === "cooling" ? action : "idle";
}

/**
 * Note what the room is doing now; only a change of activity is kept. The history's times are
 * the server's and `time` is the browser's: it is never taken to be before what is already known.
 */
export function extend(changes: Change[], time: number, activity: Activity): void {
  const last = changes[changes.length - 1];
  if (last?.activity === activity) return;
  changes.push({ time: last ? Math.max(time, last.time) : time, activity });
}

/**
 * Reduce an entity's history to its changes of activity. A record from after `now`, by a server
 * clock ahead of the browser's, counts as from now.
 */
export function changesFrom(records: HistoryState[], now = Infinity): Change[] {
  const changes: Change[] = [];
  for (const record of records) {
    extend(changes, Math.min(record.lu * 1000, now), activityIn(record.s, record.a));
  }
  return changes;
}

/**
 * The stretches of known activity between `from` and `to` (ms). Time before the first change, and
 * time the entity was unavailable, is left out: a gap in the strip.
 */
export function segmentsIn(changes: Change[], from: number, to: number): Segment[] {
  const segments: Segment[] = [];
  changes.forEach(({ time, activity }, i) => {
    const start = Math.max(time, from);
    const end = Math.min(changes[i + 1]?.time ?? to, to);
    if (end <= start || activity === "unknown") return;
    segments.push({
      start: (start - from) / (to - from),
      end: (end - from) / (to - from),
      activity,
    });
  });
  return segments;
}

/**
 * The share of the window spent heating or cooling, or in the one activity given; undefined
 * with nothing known. Unknown time counts as not active: the share is of the whole window.
 */
export function activeShare(segments: Segment[], only?: Activity): number | undefined {
  let active = 0;
  for (const { start, end, activity } of segments) {
    if (only ? activity === only : activity !== "idle") active += end - start;
  }
  return segments.length ? active : undefined;
}

/**
 * Where the clock under a strip gets its labels: every `every`th full hour between `from` and
 * `to` (ms), in the given time zone or else the browser's; `at` is the fraction of the window.
 */
export function hourMarks(
  from: number,
  to: number,
  timeZone?: string,
  every = 6,
): { time: number; at: number }[] {
  const options = { hour: "numeric", minute: "numeric", hourCycle: "h23" } as const;
  let clock: Intl.DateTimeFormat;
  try {
    clock = new Intl.DateTimeFormat("en-US", { ...options, timeZone });
  } catch {
    clock = new Intl.DateTimeFormat("en-US", options);
  }
  // Time zones are whole quarters of an hour apart, so a full hour in any is one of these.
  const QUARTER = 15 * 60 * 1000;
  const marks: { time: number; at: number }[] = [];
  for (let time = Math.ceil(from / QUARTER) * QUARTER; time < to; time += QUARTER) {
    const parts = clock.formatToParts(time);
    const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    if (part("minute") === 0 && part("hour") % every === 0) {
      marks.push({ time, at: (time - from) / (to - from) });
    }
  }
  return marks;
}

// The strip opened up into a graph: the room's temperature drawn over the heating bands.

/** The room's temperature and setpoint from this time (ms) on; undefined while not known. */
export interface Sample {
  time: number;
  current?: number;
  target?: number;
}

export interface RoomHistory {
  changes: Change[];
  samples: Sample[];
}

const numberOf = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

/** Note the room's temperatures now; only a change is kept. An "off" room has no setpoint. */
export function sample(
  samples: Sample[],
  time: number,
  state?: string,
  attributes?: Record<string, unknown>,
): void {
  const known = activityIn(state, attributes) !== "unknown";
  const current = known ? numberOf(attributes?.current_temperature) : undefined;
  const target = known && state !== "off" ? numberOf(attributes?.temperature) : undefined;
  const last = samples[samples.length - 1];
  if (!last || last.current !== current || last.target !== target) {
    samples.push({ time: last ? Math.max(time, last.time) : time, current, target });
  }
}

/** Reduce an entity's history to what the strip draws; see `changesFrom` for `now`. */
export function historyFrom(records: HistoryState[], now = Infinity): RoomHistory {
  const samples: Sample[] = [];
  for (const record of records) {
    sample(samples, Math.min(record.lu * 1000, now), record.s, record.a);
  }
  return { changes: changesFrom(records, now), samples };
}

/** Drop what was over before `from`: all but the last entry from before it. */
export function trim(history: RoomHistory, from: number): void {
  for (const list of [history.changes, history.samples]) {
    let over = 0;
    while (over + 1 < list.length && list[over + 1].time <= from) over++;
    list.splice(0, over);
  }
}

/**
 * The temperature range between `from` and `to`: what the room and its setpoint (or only the
 * `keys` given) covered, widened to at least `minSpan` degrees. The graph is drawn with two, so
 * that a steady room draws as a flat line.
 */
export function rangeOf(
  samples: Sample[],
  from: number,
  to: number,
  minSpan = 2,
  keys: ("current" | "target")[] = ["current", "target"],
): [number, number] | undefined {
  const values: number[] = [];
  samples.forEach((s, i) => {
    if (s.time > to || (samples[i + 1]?.time ?? to) <= from) return;
    for (const key of keys) {
      const value = s[key];
      if (value !== undefined) values.push(value);
    }
  });
  if (!values.length) return undefined;
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = Math.max(0, minSpan - (high - low)) / 2;
  return [low - pad, high + pad];
}

/** The size of the box the paths below are drawn in; the element stretches it to fit. */
export const GRAPH = { width: 1000, height: 100, inset: 8 };

/**
 * One of the temperatures as an SVG path: the measured one as a line through its samples, the
 * setpoint (`step`) as steps. The line breaks where the value is not known.
 */
export function linePath(
  samples: Sample[],
  key: "current" | "target",
  from: number,
  to: number,
  [low, high]: [number, number],
  step = false,
): string {
  const x = (time: number) =>
    ((Math.min(Math.max(time, from), to) - from) / (to - from)) * GRAPH.width;
  const y = (value: number) =>
    GRAPH.height -
    GRAPH.inset -
    ((value - low) / (high - low)) * (GRAPH.height - 2 * GRAPH.inset);
  const n = (value: number) => String(Math.round(value * 10) / 10);
  let path = "";
  let drawing = false;
  samples.forEach((s, i) => {
    const next = samples[i + 1];
    const until = next?.time ?? to;
    const value = s[key];
    // A sample at the very end is the room as it is now: the line runs up to it.
    if (s.time > to || until <= from || value === undefined) {
      drawing = false;
      return;
    }
    if (!drawing) path += `M${n(x(s.time))},${n(y(value))}`;
    else path += step ? `V${n(y(value))}` : `L${n(x(s.time))},${n(y(value))}`;
    drawing = true;
    // Hold the value to where the next one takes over, or to where it stops being known.
    if (step || next?.[key] === undefined) path += `H${n(x(until))}`;
  });
  return path;
}

/** The segments of the given activities as one SVG path of full-height bands. */
export function bandsPath(segments: Segment[], ...activities: Activity[]): string {
  return segments
    .filter(({ activity }) => activities.includes(activity))
    .map(({ start, end }) => {
      const left = Math.round(start * GRAPH.width * 10) / 10;
      const right = Math.round(end * GRAPH.width * 10) / 10;
      return `M${left},0H${right}V${GRAPH.height}H${left}Z`;
    })
    .join("");
}
