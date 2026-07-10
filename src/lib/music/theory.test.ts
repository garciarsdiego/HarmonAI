import { describe, expect, it } from "vitest";
import {
  analyzeChord,
  buildScale,
  generateLocalSuggestions,
  getBorrowedChords,
  getDiatonicChords,
  getHarmonicField,
  getRelatedKeys,
  getScaleNotes,
  getSecondaryDominants,
  getTritoneSubstitution,
  parseChordSymbol,
  transposeChordSymbol,
} from "./theory";
import { createDefaultProject } from "./catalog";

describe("scale spelling and harmonic fields", () => {
  it("spells common and remote major keys diatonically", () => {
    expect(buildScale("C", "major")).toEqual(["C", "D", "E", "F", "G", "A", "B"]);
    expect(buildScale("F#", "major")).toEqual(["F#", "G#", "A#", "B", "C#", "D#", "E#"]);
    expect(buildScale("Gb", "major")).toEqual(["Gb", "Ab", "Bb", "Cb", "Db", "Eb", "F"]);
    expect(buildScale("C", "harmonic-minor")).toEqual(["C", "D", "Eb", "F", "G", "Ab", "B"]);
  });

  it("builds triadic and seventh-note diatonic fields", () => {
    expect(getHarmonicField("C", "major").map((chord) => chord.symbol)).toEqual([
      "C",
      "Dm",
      "Em",
      "F",
      "G",
      "Am",
      "Bdim",
    ]);
    expect(getHarmonicField("C", "major", true).map((chord) => chord.symbol)).toEqual([
      "Cmaj7",
      "Dm7",
      "Em7",
      "Fmaj7",
      "G7",
      "Am7",
      "Bm7b5",
    ]);
  });

  it("offers context-shaped aliases for the UI", () => {
    const context = createDefaultProject().context;
    expect(getScaleNotes(context)).toEqual(buildScale("C", "major"));
    expect(getDiatonicChords(context).map((chord) => chord.symbol)).toEqual(getHarmonicField("C", "major").map((chord) => chord.symbol));
  });
});

describe("chord analysis", () => {
  const context = { tonic: "C", mode: "major" as const };

  it("parses extensions, alterations, inversions, and chord tones", () => {
    const chord = parseChordSymbol("Cmaj7(#11)/G");
    expect(chord?.root).toBe("C");
    expect(chord?.bass).toBe("G");
    expect(chord?.notes).toEqual(expect.arrayContaining(["C", "E", "G", "B", "F#"]));
  });

  it("analyzes diatonic, borrowed, and applied chords in key", () => {
    expect(analyzeChord("Cmaj7", context)).toMatchObject({ roman: "IMaj7", nashville: "1maj7", function: "tonic" });
    expect(analyzeChord("G7", context)).toMatchObject({ roman: "V7", degree: 5, function: "dominant" });
    expect(analyzeChord("Fm", context)).toMatchObject({ roman: "iv", degree: 4, function: "predominant" });
    expect(analyzeChord("A7", context)).toMatchObject({ roman: "V7/ii", degree: 6, function: "dominant" });
  });

  it("transposes roots and slash basses without losing the chord suffix", () => {
    expect(transposeChordSymbol("Bbmaj7/D", 2, "flats")).toBe("Cmaj7/E");
    expect(transposeChordSymbol("F#m7b5", 1, "flats")).toBe("Gm7b5");
  });
});

describe("chromatic resources and relationships", () => {
  it("finds practical modal-interchange chords", () => {
    const symbols = getBorrowedChords("C", "major").map((chord) => chord.symbol);
    expect(symbols).toEqual(expect.arrayContaining(["Fm", "Ab", "Bb"]));
    expect(symbols).not.toContain("C");
  });

  it("constructs and labels secondary dominants", () => {
    const dominants = getSecondaryDominants("C", "major");
    expect(dominants).toEqual(expect.arrayContaining([
      expect.objectContaining({ symbol: "A7", roman: "V7/ii", targetSymbol: "Dm" }),
      expect.objectContaining({ symbol: "D7", roman: "V7/V", targetSymbol: "G" }),
      expect.objectContaining({ symbol: "E7", roman: "V7/vi", targetSymbol: "Am" }),
    ]));
  });

  it("creates a correctly spelled tritone substitute with shared guide tones", () => {
    const substitution = getTritoneSubstitution("G7", "C");
    expect(substitution).toMatchObject({ symbol: "Db7", resolution: "C", roman: "subV7/I" });
    expect(substitution?.sharedGuideTones.map((note) => note.replace("Cb", "B"))).toEqual(expect.arrayContaining(["F", "B"]));
  });

  it("returns relative, parallel, dominant and subdominant tonal relations", () => {
    const related = getRelatedKeys({ tonic: "C", mode: "major" });
    expect(related).toEqual(expect.arrayContaining([
      expect.objectContaining({ tonic: "A", mode: "minor", relation: "relative" }),
      expect.objectContaining({ tonic: "G", mode: "major", relation: "dominant" }),
      expect.objectContaining({ tonic: "F", mode: "major", relation: "subdominant" }),
      expect.objectContaining({ tonic: "C", mode: "dorian", relation: "parallel-mode" }),
    ]));
  });
});

describe("local suggestions", () => {
  it("returns deterministic, theory-backed continuations and chromatic approaches", () => {
    const project = createDefaultProject();
    const first = generateLocalSuggestions(project, "continue", 80);
    const second = generateLocalSuggestions(project, "continue", 80);
    expect(first).toEqual(second);
    expect(first.length).toBeGreaterThanOrEqual(3);
    expect(first.every((suggestion) => suggestion.source === "theory")).toBe(true);
    expect(first.some((suggestion) => suggestion.technique === "secondary-dominant")).toBe(true);
  });

  it("changes its strategy for each requested goal", () => {
    const project = createDefaultProject();
    expect(generateLocalSuggestions(project, "resolve", 5)[0].technique).toBe("direct-resolution");
    expect(generateLocalSuggestions(project, "reharmonize", 5)[0].technique).toBe("diatonic-reharmonization");
    expect(generateLocalSuggestions(project, "modulate", 5)[0].technique).toMatch(/modulation/);
    expect(generateLocalSuggestions(project, "voices", 5)[0].technique).toBe("minimum-motion-voices");
    expect(generateLocalSuggestions(project, "tension", 10)[0].technique).toBe("secondary-dominant");
  });

  it("uses mood, complexity, and style as real ranking or content inputs", () => {
    const project = createDefaultProject();
    const bright = generateLocalSuggestions(project, "continue", 10, "bright");
    const dark = generateLocalSuggestions(project, "continue", 10, "dark");
    expect(bright.map((suggestion) => suggestion.technique)).not.toEqual(dark.map((suggestion) => suggestion.technique));
    expect(dark.findIndex((suggestion) => suggestion.technique === "modal-interchange"))
      .toBeLessThan(bright.findIndex((suggestion) => suggestion.technique === "modal-interchange"));

    const simple = generateLocalSuggestions(project, "continue", 1, "balanced");
    const advanced = generateLocalSuggestions(project, "continue", 10, "balanced");
    expect(advanced.length).toBeGreaterThan(simple.length);
    expect(advanced.some((suggestion) => suggestion.tension >= 0.7)).toBe(true);

    const jazz = { ...project, context: { ...project.context, style: "jazz" as const } };
    const popSymbols = generateLocalSuggestions(project, "continue", 5).flatMap((suggestion) => suggestion.chords);
    const jazzSymbols = generateLocalSuggestions(jazz, "continue", 5).flatMap((suggestion) => suggestion.chords);
    expect(popSymbols).not.toEqual(jazzSymbols);
    expect(jazzSymbols.some((symbol) => /7|9|11|13/.test(symbol))).toBe(true);
  });
});
