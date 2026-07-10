import type { EnharmonicPreference, ModeId } from "./types";
import {
  parsePitchClass,
  pitchClassToSemitone,
  transposeChordSymbol,
  transposeSpelledPitch,
} from "./theory";

export interface ProgressionTemplate {
  mode: ModeId;
  chordsInC: readonly string[];
}

export interface ProgressionTargetContext {
  tonic: string;
  enharmonic?: EnharmonicPreference;
}

/** Reference modes represented by the library's existing chordsInC data. */
export const LIBRARY_REFERENCE_TONICS: Record<ModeId, string> = {
  major: "C",
  dorian: "D",
  phrygian: "E",
  lydian: "F",
  mixolydian: "G",
  minor: "A",
  locrian: "B",
  "harmonic-minor": "A",
  "melodic-minor": "A",
};

export const transposeProgressionBetweenTonics = (
  chords: readonly string[],
  sourceTonic: string,
  targetTonic: string,
  enharmonic: EnharmonicPreference = "contextual",
) => {
  const source = pitchClassToSemitone(sourceTonic);
  const target = pitchClassToSemitone(targetTonic);
  if (source === null || target === null) return [...chords];
  const semitones = ((target - source) % 12 + 12) % 12;
  const sourceSpelling = parsePitchClass(sourceTonic);
  const targetSpelling = parsePitchClass(targetTonic);
  if (!sourceSpelling || !targetSpelling) {
    return chords.map((chord) => transposeChordSymbol(chord, semitones, enharmonic, targetTonic));
  }
  const letters = ["C", "D", "E", "F", "G", "A", "B"];
  const diatonicSteps = (
    letters.indexOf(targetSpelling.letter) - letters.indexOf(sourceSpelling.letter) + 7
  ) % 7;
  return chords.map((symbol) => {
    const normalized = symbol.trim().replaceAll("♯", "#").replaceAll("♭", "b").replaceAll(" ", "");
    const rootMatch = normalized.match(/^([A-Ga-g][#b]{0,3})/);
    if (!rootMatch) return transposeChordSymbol(symbol, semitones, enharmonic, targetTonic);
    const root = `${rootMatch[1][0].toUpperCase()}${rootMatch[1].slice(1)}`;
    let suffix = normalized.slice(rootMatch[0].length);
    const bassMatch = suffix.match(/\/([A-Ga-g][#b]{0,3})$/);
    const bass = bassMatch
      ? `${bassMatch[1][0].toUpperCase()}${bassMatch[1].slice(1)}`
      : null;
    if (bassMatch) suffix = suffix.slice(0, bassMatch.index);
    const transposedRoot = transposeSpelledPitch(root, diatonicSteps, semitones);
    const transposedBass = bass ? transposeSpelledPitch(bass, diatonicSteps, semitones) : null;
    return `${transposedRoot}${suffix}${transposedBass ? `/${transposedBass}` : ""}`;
  });
};

/** Transposes a library template to the active tonic without changing chord qualities or inversions. */
export const getContextualLibraryProgression = (
  template: ProgressionTemplate,
  context: ProgressionTargetContext,
) => transposeProgressionBetweenTonics(
  template.chordsInC,
  LIBRARY_REFERENCE_TONICS[template.mode],
  context.tonic,
  context.enharmonic,
);
