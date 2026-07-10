import { describe, expect, it } from "vitest";
import type { TemperamentId, TimedNote } from "./types";
import { getNoteTuning, getTimedNoteTuning, parseTuningNote } from "./tuning";

const context = (temperament: TemperamentId, tonic = "C") => ({
  temperament,
  tonic,
  concertPitch: 440,
});

describe("temperament-aware tuning", () => {
  it("anchors concert A exactly in every temperament", () => {
    for (const temperament of ["12-tet", "19-tet", "24-tet", "just", "pythagorean"] as const) {
      expect(getNoteTuning("A4", context(temperament))?.frequency).toBeCloseTo(440, 10);
    }
  });

  it("distinguishes enharmonic spellings in 19-TET", () => {
    const cSharp = getNoteTuning("C#4", context("19-tet"));
    const dFlat = getNoteTuning("Db4", context("19-tet"));
    expect(cSharp?.frequency).not.toBeCloseTo(dFlat?.frequency ?? 0, 8);
    expect(cSharp?.divisionStep).toBe(77);
    expect(dFlat?.divisionStep).toBe(78);
  });

  it("makes quarter-tone spellings audible in 24-TET", () => {
    const c = getNoteTuning("C4", context("24-tet"));
    const cHalfSharp = getNoteTuning("C𝄲4", context("24-tet"));
    const cSharp = getNoteTuning("C#4", context("24-tet"));
    expect(cHalfSharp?.frequency).toBeGreaterThan(c?.frequency ?? Infinity);
    expect(cHalfSharp?.frequency).toBeLessThan(cSharp?.frequency ?? 0);
    expect(cHalfSharp?.centsFromEqual).toBeCloseTo(50, 8);
    expect(getNoteTuning("Dv4", context("24-tet"))?.centsFromEqual).toBeCloseTo(-50, 8);
    expect(getNoteTuning("C^4", context("12-tet"))).toBeNull();
  });

  it("preserves characteristic just and Pythagorean ratios", () => {
    const justC = getNoteTuning("C4", context("just"));
    const justE = getNoteTuning("E4", context("just"));
    expect((justE?.frequency ?? 0) / (justC?.frequency ?? 1)).toBeCloseTo(5 / 4, 10);
    expect((justE?.centsFromEqual ?? 0) - (justC?.centsFromEqual ?? 0)).toBeCloseTo(-13.686, 2);

    const pythC = getNoteTuning("C4", context("pythagorean"));
    const pythG = getNoteTuning("G4", context("pythagorean"));
    expect((pythG?.frequency ?? 0) / (pythC?.frequency ?? 1)).toBeCloseTo(3 / 2, 10);
    expect((pythG?.centsFromEqual ?? 0) - (pythC?.centsFromEqual ?? 0)).toBeCloseTo(1.955, 2);
  });

  it("returns a render-ready TimedNote without losing timing data", () => {
    const timedNote: TimedNote = { id: "note_1", note: "F#4", start: 2, duration: 1.5, velocity: 0.72 };
    expect(getTimedNoteTuning(timedNote, context("19-tet", "G"))).toMatchObject({
      id: "note_1",
      note: "F#4",
      start: 2,
      duration: 1.5,
      velocity: 0.72,
      temperament: "19-tet",
    });
    expect(parseTuningNote("not-a-note")).toBeNull();
  });
});
