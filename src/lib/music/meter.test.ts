import { describe, expect, it } from "vitest";
import {
  barBeatToQuarterNotes,
  isCompoundMeter,
  quarterNotesPerBar,
  quarterNotesPerMeterBeat,
  quarterNotesToBarBeat,
} from "./meter";

describe("meter math", () => {
  it("uses the denominator when measuring a bar", () => {
    expect(quarterNotesPerBar([4, 4])).toBe(4);
    expect(quarterNotesPerBar([6, 8])).toBe(3);
    expect(quarterNotesPerBar([7, 8])).toBe(3.5);
    expect(quarterNotesPerMeterBeat([6, 8])).toBe(0.5);
  });

  it("round-trips display bar and beat positions in asymmetric meters", () => {
    expect(quarterNotesToBarBeat(3.5, [7, 8])).toEqual({ bar: 2, beat: 1, beatFraction: 0 });
    expect(quarterNotesToBarBeat(2.75, [7, 8])).toEqual({ bar: 1, beat: 6, beatFraction: 0.5 });
    expect(barBeatToQuarterNotes(2, 1, [7, 8])).toBe(3.5);
  });

  it("distinguishes compound from irregular eighth-note meters", () => {
    expect(isCompoundMeter([6, 8])).toBe(true);
    expect(isCompoundMeter([12, 8])).toBe(true);
    expect(isCompoundMeter([7, 8])).toBe(false);
  });
});
