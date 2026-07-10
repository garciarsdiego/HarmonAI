import { describe, expect, it } from "vitest";
import { normalizeModelSuggestions } from "./suggestions";

const modelSuggestion = {
  title: " Upper line ",
  description: " Contrary motion ",
  chords: ["Dm7", "G7"],
  technique: " Voice leading ",
  tension: 7,
  confidence: 0.9,
  tags: [" voice "],
  explanation: " A singable line. ",
  voiceNotes: [" e4 ", "F♯4", "not-a-note"],
};

describe("AI suggestion normalization", () => {
  it("preserves a generated voice line without replacing its source harmony", () => {
    const [result] = normalizeModelSuggestions([modelSuggestion], {
      goal: "voices",
      projectChords: ["C", "G/B", "Am", "F"],
      idSeed: "test",
    });
    expect(result.id).toBe("ai_test_0");
    expect(result.chords).toEqual(["C", "G/B", "Am", "F"]);
    expect(result.voiceNotes).toEqual(["E4", "F#4"]);
    expect(result.tension).toBe(0.7);
  });

  it("does not leak voice notes into non-voice suggestions", () => {
    const [result] = normalizeModelSuggestions([modelSuggestion], {
      goal: "continue",
      projectChords: ["C"],
      idSeed: "test",
    });
    expect(result.chords).toEqual(["Dm7", "G7"]);
    expect(result.voiceNotes).toEqual([]);
  });
});
