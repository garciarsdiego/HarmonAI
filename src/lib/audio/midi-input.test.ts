import { describe, expect, it } from "vitest";

import { parseMidiMessage } from "./midi-input";

describe("parseMidiMessage", () => {
  it("normalizes note-on and velocity-zero note-off messages", () => {
    expect(parseMidiMessage([0x90, 60, 127], 12)).toMatchObject({
      type: "note-on",
      channel: 1,
      note: 60,
      noteName: "C4",
      velocity: 1,
      receivedTime: 12,
    });
    expect(parseMidiMessage([0x92, 60, 0], 20)).toMatchObject({
      type: "note-off",
      channel: 3,
      noteName: "C4",
    });
  });

  it("normalizes the center and extremes of pitch bend", () => {
    expect(parseMidiMessage([0xe0, 0, 64])?.pitchBend).toBe(0);
    expect(parseMidiMessage([0xe0, 0, 0])?.pitchBend).toBe(-1);
    expect(parseMidiMessage([0xe0, 127, 127])?.pitchBend).toBe(1);
  });
});
