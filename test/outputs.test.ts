import { describe, expect, it } from "vitest";
import { buildStrip, parseOutputs } from "../src/outputs";

describe("parseOutputs", () => {
  it("reads the channel list", () => {
    expect(parseOutputs("#1, #3, #12")).toEqual([1, 3, 12]);
    expect(parseOutputs("none")).toEqual([]);
    expect(parseOutputs("unavailable")).toEqual([]);
    expect(parseOutputs(undefined)).toEqual([]);
  });
});

describe("buildStrip", () => {
  it("lists the outputs wired to a room, in output order", () => {
    const strip = buildStrip([
      { room: "bath", channels: [6] },
      { room: "kitchen", channels: [4, 3] },
      { room: "hall", channels: [] },
    ]);
    expect(strip).toEqual([
      { channel: 3, room: "kitchen" },
      { channel: 4, room: "kitchen" },
      { channel: 6, room: "bath" },
    ]);
  });

  it("is empty when nothing is assigned", () => {
    expect(buildStrip([{ room: "a", channels: [] }])).toEqual([]);
  });
});
