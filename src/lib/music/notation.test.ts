import { describe, expect, it } from "vitest";
import { formatChordNotation, formatPitchAsSolfege, getChordNotationParts } from "./notation";

const context = { tonic: "C", mode: "major" as const, notation: "letters" as const };

describe("central chord notation formatter", () => {
  it("formats every supported notation mode from the same analysis", () => {
    const parts = getChordNotationParts("Dm7", context);
    expect(parts).toEqual({
      letters: "Dm7",
      solfege: "Rem7",
      roman: "ii7",
      nashville: "2m7",
      combined: "Dm7 · ii7 · 2m7",
    });
  });

  it("retains extensions, accidentals, and slash basses in letter and solfege modes", () => {
    expect(formatChordNotation("Bbmaj7/D", context, "letters")).toBe("Bbmaj7/D");
    expect(formatChordNotation("Bbmaj7/D", context, "solfege")).toBe("Tibmaj7/Re");
    expect(formatPitchAsSolfege("F#")).toBe("Fa#");
  });

  it("uses the requested key for functional notation", () => {
    const gContext = { ...context, tonic: "G", notation: "roman" as const };
    expect(formatChordNotation("D7", gContext)).toBe("V7");
    expect(formatChordNotation("D7", { ...gContext, notation: "nashville" })).toBe("57");
  });
});
