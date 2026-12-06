import { describe, expect, it } from "vitest";
import {
  activeShare,
  activityIn,
  bandsPath,
  changesFrom,
  extend,
  historyFrom,
  hourMarks,
  linePath,
  rangeOf,
  segmentsIn,
  trim,
} from "../src/history";

const HOUR = 3600;
const record = (hour: number, s: string, hvac_action?: string) => ({
  s,
  a: { hvac_action },
  lu: hour * HOUR,
});

describe("activityIn", () => {
  it("reads the action, and counts off as idle", () => {
    expect(activityIn("heat", { hvac_action: "heating" })).toBe("heating");
    expect(activityIn("heat", { hvac_action: "cooling" })).toBe("cooling");
    expect(activityIn("heat", { hvac_action: "idle" })).toBe("idle");
    expect(activityIn("off", { hvac_action: "off" })).toBe("idle");
    // An "off" room still heats below its frost-protection setpoint.
    expect(activityIn("off", { hvac_action: "heating" })).toBe("heating");
    expect(activityIn("unavailable")).toBe("unknown");
    expect(activityIn(undefined)).toBe("unknown");
  });
});

describe("changesFrom", () => {
  it("keeps only the changes of activity", () => {
    const changes = changesFrom([
      record(0, "heat", "idle"),
      record(1, "heat", "idle"), // the temperature moved
      record(2, "heat", "heating"),
      record(3, "heat", "heating"),
      record(4, "unavailable"),
      record(5, "heat", "idle"),
    ]);
    expect(changes).toEqual([
      { time: 0, activity: "idle" },
      { time: 2 * HOUR * 1000, activity: "heating" },
      { time: 4 * HOUR * 1000, activity: "unknown" },
      { time: 5 * HOUR * 1000, activity: "idle" },
    ]);
    extend(changes, 6 * HOUR * 1000, "idle");
    expect(changes).toHaveLength(4);
    extend(changes, 7 * HOUR * 1000, "cooling");
    expect(changes).toHaveLength(5);
  });
});

describe("segmentsIn", () => {
  const changes = [
    { time: -5, activity: "heating" as const },
    { time: 20, activity: "unknown" as const },
    { time: 40, activity: "idle" as const },
    { time: 80, activity: "cooling" as const },
    { time: 150, activity: "idle" as const },
  ];

  it("clips to the window and leaves the unknown out", () => {
    expect(segmentsIn(changes, 0, 100)).toEqual([
      { start: 0, end: 0.2, activity: "heating" },
      { start: 0.4, end: 0.8, activity: "idle" },
      { start: 0.8, end: 1, activity: "cooling" },
    ]);
  });

  it("starts where the history starts", () => {
    expect(segmentsIn([{ time: 50, activity: "idle" }], 0, 100)).toEqual([
      { start: 0.5, end: 1, activity: "idle" },
    ]);
    expect(segmentsIn([], 0, 100)).toEqual([]);
  });

  it("gives the active share of the whole window, unknown time included", () => {
    // 20 heating + 20 unknown + 40 idle + 20 cooling.
    expect(activeShare(segmentsIn(changes, 0, 100))).toBeCloseTo(0.4);
    expect(activeShare([])).toBeUndefined();
    // And of one activity alone, for a day with both.
    expect(activeShare(segmentsIn(changes, 0, 100), "cooling")).toBeCloseTo(0.2);
  });

  it("never puts what happens now before what is known, whatever the clocks say", () => {
    // The server's clock is ahead of the browser's, which says it is 3000 now.
    const ahead = changesFrom([record(0, "heat", "idle"), record(1, "heat", "heating")], 3000);
    expect(ahead).toEqual([
      { time: 0, activity: "idle" },
      { time: 3000, activity: "heating" },
    ]);
    extend(ahead, 2000, "idle");
    expect(ahead[2]).toEqual({ time: 3000, activity: "idle" });
  });

  it("marks every sixth hour of the day, in the time zone asked for", () => {
    const from = Date.UTC(2026, 0, 10, 9, 20);
    const to = from + 24 * HOUR * 1000;
    const hoursIn = (zone: string) =>
      hourMarks(from, to, zone).map(({ time }) => new Date(time).toISOString().slice(11, 16));
    expect(hoursIn("UTC")).toEqual(["12:00", "18:00", "00:00", "06:00"]);
    // India is five and a half hours ahead: its full hours are UTC's half hours.
    expect(hoursIn("Asia/Kolkata")).toEqual(["12:30", "18:30", "00:30", "06:30"]);
    expect(hourMarks(from, to, "UTC")[0].at).toBeCloseTo((2 + 40 / 60) / 24);
    // A zone the browser does not know falls back to its own.
    expect(hourMarks(from, to, "Nowhere/Land")).toHaveLength(4);
  });
});

describe("the graph", () => {
  const at = (hour: number, s: string, current?: number, target?: number) => ({
    s,
    a: { hvac_action: "idle", current_temperature: current, temperature: target },
    lu: hour * HOUR,
  });
  const { samples } = historyFrom([
    at(-1, "heat", 20, 21),
    at(2, "heat", 20, 21), // nothing changed
    at(5, "heat", 21, 21),
    at(6, "unavailable"),
    at(8, "off", 20, 5),
  ]);
  const from = 0;
  const to = 10 * HOUR * 1000;

  it("keeps the changes of temperature, and no setpoint for an off room", () => {
    expect(samples).toEqual([
      { time: -1 * HOUR * 1000, current: 20, target: 21 },
      { time: 5 * HOUR * 1000, current: 21, target: 21 },
      { time: 6 * HOUR * 1000, current: undefined, target: undefined },
      { time: 8 * HOUR * 1000, current: 20, target: undefined },
    ]);
  });

  it("scales to what the room covered, at least two degrees", () => {
    expect(rangeOf(samples, from, to)).toEqual([19.5, 21.5]);
    expect(rangeOf(samples, from, to, 0)).toEqual([20, 21]);
    expect(rangeOf([], from, to)).toBeUndefined();
  });

  it("draws the temperature as a line that breaks where it is unknown", () => {
    // 20 degrees is at the bottom inset (y 92), 21 at the top (y 8).
    expect(linePath(samples, "current", from, to, [20, 21])).toBe(
      "M0,92L500,8H600M800,92H1000",
    );
    expect(linePath(samples, "target", from, to, [20, 21], true)).toBe("M0,8H500V8H600");
  });

  it("forgets what was over before the window", () => {
    const history = {
      changes: [
        { time: 0, activity: "idle" as const },
        { time: 10, activity: "heating" as const },
        { time: 20, activity: "idle" as const },
        { time: 30, activity: "heating" as const },
      ],
      samples: [{ time: 25, current: 20 }],
    };
    trim(history, 25);
    // The one from before the window still says how the window starts.
    expect(history.changes.map((c) => c.time)).toEqual([20, 30]);
    expect(history.samples).toHaveLength(1);
    trim(history, 100);
    expect(history.changes.map((c) => c.time)).toEqual([30]);
  });

  it("draws the activity as bands", () => {
    const segments = [
      { start: 0, end: 0.25, activity: "idle" as const },
      { start: 0.25, end: 0.5, activity: "heating" as const },
    ];
    expect(bandsPath(segments, "heating")).toBe("M250,0H500V100H250Z");
    expect(bandsPath(segments, "cooling")).toBe("");
  });
});
