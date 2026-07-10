import type { MusicalContext, NotationMode } from "./types";
import { analyzeChord, parseChordSymbol, parsePitchClass } from "./theory";

export type NotationContext = Pick<
  MusicalContext,
  "tonic" | "mode" | "notation"
>;

export interface ChordNotationParts {
  letters: string;
  solfege: string;
  roman: string;
  nashville: string;
  combined: string;
}

const SOLFEGE_BY_LETTER: Record<string, string> = {
  C: "Do",
  D: "Re",
  E: "Mi",
  F: "Fa",
  G: "Sol",
  A: "La",
  B: "Ti",
};

/** Converts a spelled pitch class to fixed-Do solfege while retaining accidentals. */
export const formatPitchAsSolfege = (pitch: string) => {
  const parsed = parsePitchClass(pitch);
  if (!parsed) return pitch;
  return `${SOLFEGE_BY_LETTER[parsed.letter]}${parsed.accidental}`;
};

/**
 * Produces every supported representation once so views can switch notation
 * without each component reimplementing harmonic analysis.
 */
export const getChordNotationParts = (
  symbol: string,
  context: Pick<NotationContext, "tonic" | "mode">,
): ChordNotationParts => {
  const parsed = parseChordSymbol(symbol);
  const analysis = analyzeChord(symbol, context);
  const letters = parsed?.normalizedSymbol ?? symbol.trim();
  const solfege = parsed
    ? `${formatPitchAsSolfege(parsed.root)}${parsed.suffix}${parsed.bass ? `/${formatPitchAsSolfege(parsed.bass)}` : ""}`
    : letters;
  const roman = analysis?.roman ?? letters;
  const nashville = analysis?.nashville ?? letters;
  return {
    letters,
    solfege,
    roman,
    nashville,
    combined: `${letters} · ${roman} · ${nashville}`,
  };
};

/** Central display formatter for chord symbols across every visualizer. */
export const formatChordNotation = (
  symbol: string,
  context: NotationContext,
  notation: NotationMode = context.notation,
) => getChordNotationParts(symbol, context)[notation];

/** Formats a sequence consistently using one harmonic context. */
export const formatProgressionNotation = (
  symbols: readonly string[],
  context: NotationContext,
  notation: NotationMode = context.notation,
) => symbols.map((symbol) => formatChordNotation(symbol, context, notation));
