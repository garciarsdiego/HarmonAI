import type { MusicalContext, TemperamentId, TimedNote } from "./types";
import { pitchClassToSemitone } from "./theory";

export type TuningContext = Pick<MusicalContext, "temperament" | "concertPitch" | "tonic">;

export interface ParsedTuningNote {
  letter: "A" | "B" | "C" | "D" | "E" | "F" | "G";
  accidentals: string;
  octave: number;
  /** 12-TET MIDI coordinate; quarter-tone spellings may produce a half-integer. */
  midi: number;
  /** Fractional-semitone alteration contributed by half-sharp/half-flat symbols. */
  quarterToneOffset: number;
  hasQuarterTone: boolean;
}

export interface TunedNoteResult {
  note: string;
  midi: number;
  frequency: number;
  /** Signed deviation from the conventional 12-TET note, ignoring any quarter-tone modifier. */
  centsFromEqual: number;
  temperament: TemperamentId;
  concertPitch: number;
  tonic: string;
  divisionStep: number | null;
}

export interface TunedTimedNote extends TimedNote, TunedNoteResult {}

const NATURAL_SEMITONES: Record<ParsedTuningNote["letter"], number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

const EDO_NATURAL_STEPS: Record<12 | 19 | 24, Record<ParsedTuningNote["letter"], number>> = {
  12: { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 },
  19: { C: 0, D: 3, E: 6, F: 8, G: 11, A: 14, B: 17 },
  24: { C: 0, D: 4, E: 8, F: 10, G: 14, A: 18, B: 22 },
};

export const JUST_RATIOS = [
  1,
  16 / 15,
  9 / 8,
  6 / 5,
  5 / 4,
  4 / 3,
  45 / 32,
  3 / 2,
  8 / 5,
  5 / 3,
  9 / 5,
  15 / 8,
] as const;

export const PYTHAGOREAN_RATIOS = [
  1,
  256 / 243,
  9 / 8,
  32 / 27,
  81 / 64,
  4 / 3,
  729 / 512,
  3 / 2,
  128 / 81,
  27 / 16,
  16 / 9,
  243 / 128,
] as const;

const modulo = (value: number, divisor: number) => ((value % divisor) + divisor) % divisor;
const floorDiv = (value: number, divisor: number) => Math.floor(value / divisor);

const normalizeTuningSpelling = (note: string) => note
  .trim()
  .replaceAll("♯", "#")
  .replaceAll("♭", "b")
  .replaceAll("𝄲", "^")
  .replaceAll("𝄳", "v");

export const parseTuningNote = (note: string): ParsedTuningNote | null => {
  const match = normalizeTuningSpelling(note).match(/^([A-Ga-g])([#b^v]*)(-?\d+)$/);
  if (!match) return null;
  const letter = match[1].toUpperCase() as ParsedTuningNote["letter"];
  const accidentals = match[2];
  const octave = Number(match[3]);
  if (!Number.isSafeInteger(octave) || octave < -1 || octave > 9) return null;
  let semitoneOffset = 0;
  let quarterToneOffset = 0;
  let hasQuarterTone = false;
  for (const accidental of accidentals) {
    if (accidental === "#") semitoneOffset += 1;
    else if (accidental === "b") semitoneOffset -= 1;
    else if (accidental === "^") {
      semitoneOffset += 0.5;
      quarterToneOffset += 0.5;
      hasQuarterTone = true;
    } else if (accidental === "v") {
      semitoneOffset -= 0.5;
      quarterToneOffset -= 0.5;
      hasQuarterTone = true;
    }
  }
  return {
    letter,
    accidentals,
    octave,
    midi: (octave + 1) * 12 + NATURAL_SEMITONES[letter] + semitoneOffset,
    quarterToneOffset,
    hasQuarterTone,
  };
};

const equalFrequency = (midi: number, concertPitch: number) =>
  concertPitch * 2 ** ((midi - 69) / 12);

const edoAccidentalSteps = (accidentals: string, divisions: 12 | 19 | 24) => {
  let steps = 0;
  for (const accidental of accidentals) {
    if (accidental === "#") steps += divisions === 24 ? 2 : 1;
    else if (accidental === "b") steps -= divisions === 24 ? 2 : 1;
    else if (accidental === "^") steps += 1;
    else if (accidental === "v") steps -= 1;
  }
  return steps;
};

const edoFrequency = (
  note: ParsedTuningNote,
  divisions: 12 | 19 | 24,
  concertPitch: number,
) => {
  if (note.hasQuarterTone && divisions !== 24) return null;
  const absoluteStep = note.octave * divisions
    + EDO_NATURAL_STEPS[divisions][note.letter]
    + edoAccidentalSteps(note.accidentals, divisions);
  const a4Step = 4 * divisions + EDO_NATURAL_STEPS[divisions].A;
  return {
    frequency: concertPitch * 2 ** ((absoluteStep - a4Step) / divisions),
    divisionStep: absoluteStep,
  };
};

const ratioAtMidi = (midi: number, tonicPitchClass: number, ratios: readonly number[]) => {
  const delta = midi - tonicPitchClass;
  return 2 ** floorDiv(delta, 12) * ratios[modulo(delta, 12)];
};

const ratioFrequency = (
  note: ParsedTuningNote,
  context: TuningContext,
  ratios: readonly number[],
) => {
  if (note.hasQuarterTone || !Number.isInteger(note.midi)) return null;
  const tonicPitchClass = pitchClassToSemitone(context.tonic);
  if (tonicPitchClass === null) return null;
  const noteRatio = ratioAtMidi(note.midi, tonicPitchClass, ratios);
  const concertARatio = ratioAtMidi(69, tonicPitchClass, ratios);
  return context.concertPitch * (noteRatio / concertARatio);
};

export const getNoteTuning = (
  noteName: string,
  context: TuningContext,
): TunedNoteResult | null => {
  const note = parseTuningNote(noteName);
  if (!note || !Number.isFinite(context.concertPitch) || context.concertPitch <= 0) return null;
  let frequency: number | null = null;
  let divisionStep: number | null = null;
  if (context.temperament === "12-tet") {
    const result = edoFrequency(note, 12, context.concertPitch);
    frequency = result?.frequency ?? null;
    divisionStep = result?.divisionStep ?? null;
  } else if (context.temperament === "19-tet") {
    const result = edoFrequency(note, 19, context.concertPitch);
    frequency = result?.frequency ?? null;
    divisionStep = result?.divisionStep ?? null;
  } else if (context.temperament === "24-tet") {
    const result = edoFrequency(note, 24, context.concertPitch);
    frequency = result?.frequency ?? null;
    divisionStep = result?.divisionStep ?? null;
  } else {
    frequency = ratioFrequency(
      note,
      context,
      context.temperament === "just" ? JUST_RATIOS : PYTHAGOREAN_RATIOS,
    );
  }
  if (frequency === null || !Number.isFinite(frequency) || frequency <= 0) return null;
  const equal = equalFrequency(note.midi - note.quarterToneOffset, context.concertPitch);
  return {
    note: noteName,
    midi: note.midi,
    frequency,
    centsFromEqual: 1200 * Math.log2(frequency / equal),
    temperament: context.temperament,
    concertPitch: context.concertPitch,
    tonic: context.tonic,
    divisionStep,
  };
};

export const getTimedNoteTuning = (
  timedNote: TimedNote,
  context: TuningContext,
): TunedTimedNote | null => {
  const tuning = getNoteTuning(timedNote.note, context);
  return tuning ? { ...timedNote, ...tuning } : null;
};

export const frequencyForTimedNote = (timedNote: TimedNote, context: TuningContext) =>
  getTimedNoteTuning(timedNote, context)?.frequency ?? null;
