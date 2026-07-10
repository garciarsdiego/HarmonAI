import { describe, expect, it } from "vitest";
import { PROGRESSION_LIBRARY } from "./catalog";
import { getContextualLibraryProgression, transposeProgressionBetweenTonics } from "./progressions";

describe("contextual progression library", () => {
  it("transposes major templates to the active tonic", () => {
    const axis = PROGRESSION_LIBRARY.find((item) => item.id === "axis");
    expect(axis).toBeDefined();
    expect(getContextualLibraryProgression(axis!, { tonic: "D", enharmonic: "sharps" }))
      .toEqual(["D", "A", "Bm", "G"]);
  });

  it("uses A as the reference tonic for legacy minor templates", () => {
    const andalusian = PROGRESSION_LIBRARY.find((item) => item.id === "andalusian");
    expect(andalusian).toBeDefined();
    expect(getContextualLibraryProgression(andalusian!, { tonic: "C", enharmonic: "flats" }))
      .toEqual(["Cm", "Bb", "Ab", "G"]);
  });

  it("preserves extensions, alterations, and slash basses", () => {
    expect(transposeProgressionBetweenTonics(
      ["C6/9", "A7", "Dm9", "G13", "E/G#"],
      "C",
      "Bb",
      "flats",
    )).toEqual(["Bb6/9", "G7", "Cm9", "F13", "D/F#"]);
  });
});
