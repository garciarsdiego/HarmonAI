import { MODES } from "./catalog";
import type {
  EnharmonicPreference,
  HarmonicAnalysis,
  HarmonicSuggestion,
  ModeId,
  MusicalContext,
  StudioProject,
  StyleId,
  SuggestionGoal,
} from "./types";

const NATURAL_PITCH_CLASSES: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

const LETTERS = ["C", "D", "E", "F", "G", "A", "B"] as const;
const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;
const FLAT_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"] as const;
const MAJOR_FORMULA = [0, 2, 4, 5, 7, 9, 11] as const;

const mod = (value: number, divisor = 12) => ((value % divisor) + divisor) % divisor;

const normalizeAccidentals = (value: string) => value.replaceAll("♯", "#").replaceAll("♭", "b");

const accidentalOffset = (accidental: string) =>
  [...normalizeAccidentals(accidental)].reduce((sum, token) => sum + (token === "#" ? 1 : -1), 0);

const accidentalString = (offset: number) => {
  if (offset > 0) return "#".repeat(offset);
  if (offset < 0) return "b".repeat(-offset);
  return "";
};

const signedDifference = (actual: number, expected: number) => {
  const difference = mod(actual - expected);
  return difference > 6 ? difference - 12 : difference;
};

export interface ParsedPitchClass {
  letter: (typeof LETTERS)[number];
  accidental: string;
  name: string;
  pitchClass: number;
}

export const parsePitchClass = (value: string): ParsedPitchClass | null => {
  const match = normalizeAccidentals(value.trim()).match(/^([A-Ga-g])([#b]{0,3})$/);
  if (!match) return null;
  const letter = match[1].toUpperCase() as ParsedPitchClass["letter"];
  const accidental = match[2];
  return {
    letter,
    accidental,
    name: `${letter}${accidental}`,
    pitchClass: mod(NATURAL_PITCH_CLASSES[letter] + accidentalOffset(accidental)),
  };
};

export const pitchClassToSemitone = (value: string) => parsePitchClass(value)?.pitchClass ?? null;

const modeFormula = (mode: ModeId) => MODES.find((candidate) => candidate.id === mode)?.formula ?? MAJOR_FORMULA;

const preferFlatsForKey = (tonic?: string) => {
  if (!tonic) return false;
  const normalized = normalizeAccidentals(tonic);
  return normalized.includes("b") || ["F", "Bb", "Eb", "Ab", "Db", "Gb", "Cb"].includes(normalized);
};

export const spellPitchClass = (
  pitchClass: number,
  preference: EnharmonicPreference = "contextual",
  contextTonic?: string,
) => {
  const useFlats = preference === "flats" || (preference === "contextual" && preferFlatsForKey(contextTonic));
  return (useFlats ? FLAT_NAMES : SHARP_NAMES)[mod(pitchClass)];
};

const spellPitchClassOnLetter = (pitchClass: number, letter: ParsedPitchClass["letter"]) => {
  const offset = signedDifference(pitchClass, NATURAL_PITCH_CLASSES[letter]);
  return `${letter}${accidentalString(offset)}`;
};

/** Transposes while preserving a requested diatonic letter distance. */
export const transposeSpelledPitch = (pitch: string, diatonicSteps: number, semitones: number) => {
  const parsed = parsePitchClass(pitch);
  if (!parsed) return pitch;
  const sourceLetter = LETTERS.indexOf(parsed.letter);
  const targetLetter = LETTERS[mod(sourceLetter + diatonicSteps, LETTERS.length)];
  return spellPitchClassOnLetter(mod(parsed.pitchClass + semitones), targetLetter);
};

export const transposePitchClass = (
  pitch: string,
  semitones: number,
  preference: EnharmonicPreference = "contextual",
  contextTonic?: string,
) => {
  const parsed = parsePitchClass(pitch);
  if (!parsed) return pitch;
  let effectivePreference = preference;
  if (preference === "contextual" && !contextTonic) {
    if (parsed.accidental.includes("b")) effectivePreference = "flats";
    if (parsed.accidental.includes("#")) effectivePreference = "sharps";
  }
  return spellPitchClass(mod(parsed.pitchClass + semitones), effectivePreference, contextTonic);
};

const splitChordSymbol = (symbol: string) => {
  const normalized = normalizeAccidentals(symbol.trim()).replaceAll(" ", "");
  const rootMatch = normalized.match(/^([A-Ga-g])([#b]{0,2})/);
  if (!rootMatch) return null;
  const root = `${rootMatch[1].toUpperCase()}${rootMatch[2]}`;
  let suffixAndBass = normalized.slice(rootMatch[0].length);
  let bass: string | undefined;
  const bassMatch = suffixAndBass.match(/\/([A-Ga-g][#b]{0,2})$/);
  if (bassMatch) {
    bass = `${bassMatch[1][0].toUpperCase()}${bassMatch[1].slice(1)}`;
    suffixAndBass = suffixAndBass.slice(0, bassMatch.index);
  }
  return { root, suffix: suffixAndBass, bass };
};

export const transposeChordSymbol = (
  symbol: string,
  semitones: number,
  preference: EnharmonicPreference = "contextual",
  contextTonic?: string,
) => {
  const split = splitChordSymbol(symbol);
  if (!split) return symbol;
  const root = transposePitchClass(split.root, semitones, preference, contextTonic);
  const bass = split.bass ? transposePitchClass(split.bass, semitones, preference, contextTonic) : undefined;
  return `${root}${split.suffix}${bass ? `/${bass}` : ""}`;
};

export const transposeProgression = (
  chords: string[],
  semitones: number,
  preference: EnharmonicPreference = "contextual",
  contextTonic?: string,
) => chords.map((chord) => transposeChordSymbol(chord, semitones, preference, contextTonic));

export const buildScale = (tonic: string, mode: ModeId = "major") => {
  const parsedTonic = parsePitchClass(tonic);
  if (!parsedTonic) return [];
  const tonicLetterIndex = LETTERS.indexOf(parsedTonic.letter);
  return modeFormula(mode).map((offset, index) => {
    const letter = LETTERS[mod(tonicLetterIndex + index, LETTERS.length)];
    return spellPitchClassOnLetter(mod(parsedTonic.pitchClass + offset), letter);
  });
};

interface ChordToneFormula {
  degree: number;
  semitones: number;
  interval: string;
}

export type ParsedChordQuality =
  | "major"
  | "minor"
  | "diminished"
  | "augmented"
  | "suspended"
  | "power";

export interface ParsedChord {
  symbol: string;
  normalizedSymbol: string;
  root: string;
  bass?: string;
  suffix: string;
  quality: ParsedChordQuality;
  tones: ChordToneFormula[];
  notes: string[];
  intervals: string[];
  hasMinorSeventh: boolean;
  hasMajorSeventh: boolean;
  isDominant: boolean;
}

const deduplicateTones = (tones: ChordToneFormula[]) => {
  const byDegree = new Map<number, ChordToneFormula>();
  for (const tone of tones) byDegree.set(tone.degree, tone);
  return [...byDegree.values()].sort((a, b) => a.degree - b.degree);
};

export const parseChordSymbol = (symbol: string): ParsedChord | null => {
  const split = splitChordSymbol(symbol);
  if (!split) return null;
  const root = parsePitchClass(split.root);
  if (!root) return null;
  const suffix = split.suffix.replaceAll("Δ", "maj").replaceAll("ø", "m7b5").replaceAll("°", "dim");
  const lower = suffix.toLowerCase();
  const isHalfDiminished = lower.includes("m7b5");
  const isDiminished = isHalfDiminished || lower.includes("dim") || /(^|[^a-z])o/.test(lower);
  const isAugmented = lower.includes("aug") || lower.includes("+");
  const isSus2 = lower.includes("sus2");
  const isSus = lower.includes("sus") || isSus2;
  const isPower = /^5(?:\b|$)/.test(lower);
  const isMinor = !isDiminished && !isSus && !isPower && !isAugmented && lower.startsWith("m") && !lower.startsWith("maj");

  let quality: ParsedChordQuality = "major";
  let tones: ChordToneFormula[];
  if (isDiminished) {
    quality = "diminished";
    tones = [
      { degree: 1, semitones: 0, interval: "1" },
      { degree: 3, semitones: 3, interval: "b3" },
      { degree: 5, semitones: 6, interval: "b5" },
    ];
  } else if (isAugmented) {
    quality = "augmented";
    tones = [
      { degree: 1, semitones: 0, interval: "1" },
      { degree: 3, semitones: 4, interval: "3" },
      { degree: 5, semitones: 8, interval: "#5" },
    ];
  } else if (isSus) {
    quality = "suspended";
    tones = [
      { degree: 1, semitones: 0, interval: "1" },
      isSus2 ? { degree: 2, semitones: 2, interval: "2" } : { degree: 4, semitones: 5, interval: "4" },
      { degree: 5, semitones: 7, interval: "5" },
    ];
  } else if (isPower) {
    quality = "power";
    tones = [
      { degree: 1, semitones: 0, interval: "1" },
      { degree: 5, semitones: 7, interval: "5" },
    ];
  } else if (isMinor) {
    quality = "minor";
    tones = [
      { degree: 1, semitones: 0, interval: "1" },
      { degree: 3, semitones: 3, interval: "b3" },
      { degree: 5, semitones: 7, interval: "5" },
    ];
  } else {
    tones = [
      { degree: 1, semitones: 0, interval: "1" },
      { degree: 3, semitones: 4, interval: "3" },
      { degree: 5, semitones: 7, interval: "5" },
    ];
  }

  if (lower.includes("b5")) tones = tones.map((tone) => (tone.degree === 5 ? { degree: 5, semitones: 6, interval: "b5" } : tone));
  if (lower.includes("#5")) tones = tones.map((tone) => (tone.degree === 5 ? { degree: 5, semitones: 8, interval: "#5" } : tone));

  const hasMajorSeventh = /maj7|maj9|maj11|maj13/.test(lower) || /mmaj7/.test(lower);
  const hasDiminishedSeventh = quality === "diminished" && lower.includes("dim7") && !isHalfDiminished;
  const extensionWithoutSeventh = lower.includes("add9") || lower.includes("6/9");
  const hasAnySeventh = hasMajorSeventh || /7/.test(lower) || (!extensionWithoutSeventh && /9|11|13/.test(lower));
  const hasMinorSeventh = hasAnySeventh && !hasMajorSeventh && !hasDiminishedSeventh;
  if (hasMajorSeventh) tones.push({ degree: 7, semitones: 11, interval: "7" });
  else if (hasDiminishedSeventh) tones.push({ degree: 7, semitones: 9, interval: "bb7" });
  else if (hasMinorSeventh) tones.push({ degree: 7, semitones: 10, interval: "b7" });

  const isAdd9 = lower.includes("add9");
  if (isAdd9 || /(^|[^a-z])9/.test(lower) || lower.includes("maj9") || lower.includes("m9") || lower.includes("6\/9")) {
    tones.push({ degree: 9, semitones: 2, interval: "9" });
  }
  if (/11/.test(lower)) tones.push({ degree: 11, semitones: 5, interval: "11" });
  if (/13/.test(lower)) tones.push({ degree: 13, semitones: 9, interval: "13" });
  if (/(^|[^0-9])6(?:\/9|$)/.test(lower) && !/13/.test(lower)) tones.push({ degree: 6, semitones: 9, interval: "6" });
  if (lower.includes("b9")) tones.push({ degree: 9, semitones: 1, interval: "b9" });
  if (lower.includes("#9")) tones.push({ degree: 9, semitones: 3, interval: "#9" });
  if (lower.includes("#11")) tones.push({ degree: 11, semitones: 6, interval: "#11" });
  if (lower.includes("b13")) tones.push({ degree: 13, semitones: 8, interval: "b13" });
  if (lower.includes("no3")) tones = tones.filter((tone) => tone.degree !== 3);
  if (lower.includes("no5")) tones = tones.filter((tone) => tone.degree !== 5);
  tones = deduplicateTones(tones);

  const notes = tones.map((tone) => transposeSpelledPitch(root.name, mod(tone.degree - 1, 7), tone.semitones));
  const bass = split.bass ? parsePitchClass(split.bass)?.name : undefined;
  const normalizedSuffix = suffix
    .replace(/^min/i, "m")
    .replace(/^major/i, "maj")
    .replace(/^minor/i, "m");
  return {
    symbol,
    normalizedSymbol: `${root.name}${normalizedSuffix}${bass ? `/${bass}` : ""}`,
    root: root.name,
    bass,
    suffix: normalizedSuffix,
    quality,
    tones,
    notes,
    intervals: tones.map((tone) => tone.interval),
    hasMinorSeventh,
    hasMajorSeventh,
    isDominant: quality === "major" && hasMinorSeventh,
  };
};

export type HarmonicFunction = "tonic" | "predominant" | "dominant" | "chromatic";

export interface HarmonicFieldChord {
  degree: number;
  roman: string;
  nashville: string;
  symbol: string;
  root: string;
  notes: string[];
  quality: ParsedChordQuality;
  function: HarmonicFunction;
}

const degreeFunction = (degree: number): HarmonicFunction => {
  if ([1, 3, 6].includes(degree)) return "tonic";
  if ([2, 4].includes(degree)) return "predominant";
  if ([5, 7].includes(degree)) return "dominant";
  return "chromatic";
};

const identifyTriad = (intervals: number[]): ParsedChordQuality => {
  const signature = intervals.slice(0, 3).join(",");
  if (signature === "0,4,7") return "major";
  if (signature === "0,3,7") return "minor";
  if (signature === "0,3,6") return "diminished";
  if (signature === "0,4,8") return "augmented";
  return "suspended";
};

const qualitySuffix = (quality: ParsedChordQuality) => {
  if (quality === "minor") return "m";
  if (quality === "diminished") return "dim";
  if (quality === "augmented") return "aug";
  if (quality === "suspended") return "sus";
  if (quality === "power") return "5";
  return "";
};

const romanForQuality = (degree: number, quality: ParsedChordQuality, alteration = 0, seventhKind?: string) => {
  const bases = ["I", "II", "III", "IV", "V", "VI", "VII"];
  let base = bases[degree - 1] ?? "I";
  if (quality === "minor" || quality === "diminished") base = base.toLowerCase();
  const accidental = accidentalString(alteration);
  const qualityMark = quality === "diminished" ? (seventhKind === "half-diminished" ? "ø" : "°") : quality === "augmented" ? "+" : "";
  const seventh = seventhKind === "major-seventh" ? "Maj7" : seventhKind ? "7" : "";
  return `${accidental}${base}${qualityMark}${seventh}`;
};

const seventhSuffix = (quality: ParsedChordQuality, seventhInterval: number | undefined) => {
  if (seventhInterval === undefined) return "";
  if (quality === "major" && seventhInterval === 11) return "maj7";
  if (quality === "major" && seventhInterval === 10) return "7";
  if (quality === "minor" && seventhInterval === 10) return "m7";
  if (quality === "minor" && seventhInterval === 11) return "mMaj7";
  if (quality === "diminished" && seventhInterval === 10) return "m7b5";
  if (quality === "diminished" && seventhInterval === 9) return "dim7";
  if (quality === "augmented" && seventhInterval === 11) return "augMaj7";
  return `${qualitySuffix(quality)}7`;
};

export const getHarmonicField = (tonic: string, mode: ModeId = "major", includeSevenths = false): HarmonicFieldChord[] => {
  const scale = buildScale(tonic, mode);
  if (scale.length !== 7) return [];
  return scale.map((root, index) => {
    const indices = includeSevenths ? [0, 2, 4, 6] : [0, 2, 4];
    const rootPitch = pitchClassToSemitone(root) ?? 0;
    const notes = indices.map((stack) => scale[mod(index + stack, 7)]);
    const intervals = notes.map((note) => mod((pitchClassToSemitone(note) ?? 0) - rootPitch));
    const quality = identifyTriad(intervals);
    const seventhInterval = includeSevenths ? intervals[3] : undefined;
    const suffix = includeSevenths ? seventhSuffix(quality, seventhInterval) : qualitySuffix(quality);
    const alteration = signedDifference(modeFormula(mode)[index], MAJOR_FORMULA[index]);
    const seventhKind = includeSevenths
      ? quality === "diminished" && seventhInterval === 10
        ? "half-diminished"
        : seventhInterval === 11
          ? "major-seventh"
        : "seventh"
      : undefined;
    const roman = romanForQuality(index + 1, quality, alteration, seventhKind);
    return {
      degree: index + 1,
      roman,
      nashville: `${accidentalString(alteration)}${index + 1}${quality === "minor" ? "m" : quality === "diminished" ? "dim" : ""}${includeSevenths ? "7" : ""}`,
      symbol: `${root}${suffix}`,
      root,
      notes,
      quality,
      function: degreeFunction(index + 1),
    };
  });
};

export const buildHarmonicField = getHarmonicField;

interface DegreeInfo {
  degree: number;
  alteration: number;
}

const degreeInfoForRoot = (root: string, tonic: string): DegreeInfo | null => {
  const parsedRoot = parsePitchClass(root);
  const parsedTonic = parsePitchClass(tonic);
  if (!parsedRoot || !parsedTonic) return null;
  const degree = mod(LETTERS.indexOf(parsedRoot.letter) - LETTERS.indexOf(parsedTonic.letter), 7) + 1;
  const actual = mod(parsedRoot.pitchClass - parsedTonic.pitchClass);
  return { degree, alteration: signedDifference(actual, MAJOR_FORMULA[degree - 1]) };
};

const chordPitchClassSignature = (notes: string[]) =>
  [...new Set(notes.map((note) => pitchClassToSemitone(note)).filter((value): value is number => value !== null))]
    .sort((a, b) => a - b)
    .join(",");

const fieldRomanWithoutSeventh = (roman: string) => roman.replace(/7$/, "");

const appliedDominantRoman = (parsed: ParsedChord, tonic: string, mode: ModeId) => {
  if (!parsed.isDominant) return null;
  const rootPitch = pitchClassToSemitone(parsed.root);
  if (rootPitch === null) return null;
  const resolutionPitch = mod(rootPitch + 5);
  const field = getHarmonicField(tonic, mode);
  const target = field.find((chord) => pitchClassToSemitone(chord.root) === resolutionPitch);
  if (!target || target.degree === 1) return null;
  return `V7/${fieldRomanWithoutSeventh(target.roman)}`;
};

const chordTensions = (parsed: ParsedChord) => {
  if (parsed.isDominant) return ["b9", "9", "#9", "#11", "13", "b13"];
  if (parsed.quality === "minor") return ["9", "11", "13"];
  if (parsed.quality === "major") return parsed.hasMajorSeventh ? ["9", "#11", "13"] : ["6", "9", "#11"];
  if (parsed.quality === "diminished") return ["9", "11", "b13"];
  return ["9"];
};

const chordAvoidNotes = (parsed: ParsedChord) => {
  if (parsed.isDominant) return ["11"];
  if (parsed.quality === "major") return ["4"];
  if (parsed.quality === "minor") return ["b6"];
  return [];
};

const alternateRootSpelling = (root: string) => {
  const parsed = parsePitchClass(root);
  if (!parsed) return [];
  const sharp = SHARP_NAMES[parsed.pitchClass];
  const flat = FLAT_NAMES[parsed.pitchClass];
  const alternatives = new Set<string>([sharp, flat]);
  alternatives.delete(parsed.name);
  return [...alternatives];
};

const compatibleScales = (parsed: ParsedChord, tonic: string, mode: ModeId) => {
  const chordPitchClasses = new Set(parsed.notes.map((note) => pitchClassToSemitone(note)));
  const result: string[] = [];
  const contextScale = buildScale(tonic, mode);
  if (parsed.notes.every((note) => new Set(contextScale.map((item) => pitchClassToSemitone(item))).has(pitchClassToSemitone(note)))) {
    result.push(`${tonic} ${MODES.find((item) => item.id === mode)?.label ?? mode}`);
  }
  for (const candidate of MODES) {
    const scale = new Set(buildScale(parsed.root, candidate.id).map((note) => pitchClassToSemitone(note)));
    if ([...chordPitchClasses].every((pitchClass) => scale.has(pitchClass))) {
      result.push(`${parsed.root} ${candidate.label}`);
    }
  }
  return [...new Set(result)].slice(0, 6);
};

export const analyzeChord = (symbol: string, context: Pick<MusicalContext, "tonic" | "mode">): HarmonicAnalysis | null => {
  const parsed = parseChordSymbol(symbol);
  if (!parsed) return null;
  const degreeInfo = degreeInfoForRoot(parsed.root, context.tonic);
  const contextScalePitches = new Set(buildScale(context.tonic, context.mode).map((note) => pitchClassToSemitone(note)));
  const isDiatonic = parsed.notes.every((note) => contextScalePitches.has(pitchClassToSemitone(note)));
  const appliedRoman = appliedDominantRoman(parsed, context.tonic, context.mode);
  const seventhKind = parsed.hasMajorSeventh ? "major-seventh" : parsed.hasMinorSeventh ? "seventh" : undefined;
  const roman = appliedRoman ?? (degreeInfo ? romanForQuality(degreeInfo.degree, parsed.quality, degreeInfo.alteration, seventhKind) : "?");
  const nashvilleQuality = parsed.quality === "minor" ? "m" : parsed.quality === "diminished" ? "dim" : parsed.quality === "augmented" ? "+" : "";
  const nashvilleSeventh = parsed.hasMajorSeventh ? "maj7" : parsed.hasMinorSeventh ? "7" : "";
  const nashville = degreeInfo
    ? `${accidentalString(degreeInfo.alteration)}${degreeInfo.degree}${nashvilleQuality}${nashvilleSeventh}`
    : "?";
  const harmonicFunction = appliedRoman
    ? "dominant"
    : degreeInfo && (isDiatonic || degreeInfo.alteration === 0)
      ? degreeFunction(degreeInfo.degree)
      : "chromatic";
  return {
    symbol,
    normalizedSymbol: parsed.normalizedSymbol,
    root: parsed.root,
    bass: parsed.bass,
    notes: parsed.notes,
    intervals: parsed.intervals,
    roman,
    nashville,
    degree: degreeInfo?.degree ?? null,
    function: harmonicFunction,
    quality: parsed.isDominant ? "dominant" : parsed.quality,
    compatibleScales: compatibleScales(parsed, context.tonic, context.mode),
    tensions: chordTensions(parsed),
    avoidNotes: chordAvoidNotes(parsed),
    alternateSpellings: alternateRootSpelling(parsed.root).map((root) => `${root}${parsed.suffix}`),
  };
};

export type TonalityRelation =
  | "relative"
  | "parallel-mode"
  | "dominant"
  | "subdominant"
  | "chromatic-mediant";

export interface RelatedTonality {
  tonic: string;
  mode: ModeId;
  relation: TonalityRelation;
  distance: number;
  description: string;
}

const MODE_PARENT_OFFSET: Partial<Record<ModeId, number>> = {
  major: 0,
  dorian: 2,
  phrygian: 4,
  lydian: 5,
  mixolydian: 7,
  minor: 9,
  locrian: 11,
};

export const getRelatedTonalities = (tonic: string, mode: ModeId = "major"): RelatedTonality[] => {
  const tonicPitch = pitchClassToSemitone(tonic);
  if (tonicPitch === null) return [];
  const preference: EnharmonicPreference = preferFlatsForKey(tonic) ? "flats" : "sharps";
  const related: RelatedTonality[] = [];
  if (mode === "major") {
    related.push({ tonic: spellPitchClass(tonicPitch + 9, preference), mode: "minor", relation: "relative", distance: 0, description: "Relative minor" });
  } else if (mode === "minor" || mode === "harmonic-minor" || mode === "melodic-minor") {
    related.push({ tonic: spellPitchClass(tonicPitch + 3, preference), mode: "major", relation: "relative", distance: 0, description: "Relative major" });
  } else {
    const parentOffset = MODE_PARENT_OFFSET[mode] ?? 0;
    related.push({ tonic: spellPitchClass(tonicPitch - parentOffset, preference), mode: "major", relation: "relative", distance: 0, description: "Relative parent major" });
  }
  for (const parallelMode of MODES.map((candidate) => candidate.id)) {
    if (parallelMode === mode) continue;
    related.push({ tonic, mode: parallelMode, relation: "parallel-mode", distance: 1, description: `Parallel ${parallelMode}` });
  }
  related.push(
    { tonic: spellPitchClass(tonicPitch + 7, preference), mode, relation: "dominant", distance: 1, description: "Dominant key" },
    { tonic: spellPitchClass(tonicPitch + 5, preference), mode, relation: "subdominant", distance: 1, description: "Subdominant key" },
    { tonic: spellPitchClass(tonicPitch + 3, preference), mode, relation: "chromatic-mediant", distance: 2, description: "Chromatic mediant" },
    { tonic: spellPitchClass(tonicPitch + 4, preference), mode, relation: "chromatic-mediant", distance: 2, description: "Chromatic mediant" },
    { tonic: spellPitchClass(tonicPitch + 8, preference), mode, relation: "chromatic-mediant", distance: 2, description: "Chromatic mediant" },
    { tonic: spellPitchClass(tonicPitch + 9, preference), mode, relation: "chromatic-mediant", distance: 2, description: "Chromatic mediant" },
  );
  const seen = new Set<string>();
  return related.filter((item) => {
    const key = `${pitchClassToSemitone(item.tonic)}:${item.mode}:${item.relation}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

export function getRelatedKeys(context: Pick<MusicalContext, "tonic" | "mode">): RelatedTonality[];
export function getRelatedKeys(tonic: string, mode?: ModeId): RelatedTonality[];
export function getRelatedKeys(
  tonicOrContext: string | Pick<MusicalContext, "tonic" | "mode">,
  mode: ModeId = "major",
) {
  return typeof tonicOrContext === "string"
    ? getRelatedTonalities(tonicOrContext, mode)
    : getRelatedTonalities(tonicOrContext.tonic, tonicOrContext.mode);
}

export interface BorrowedChord {
  symbol: string;
  roman: string;
  notes: string[];
  sourceModes: ModeId[];
  function: HarmonicFunction;
}

const borrowingSources = (mode: ModeId): ModeId[] => {
  if (mode === "major") return ["minor", "dorian", "phrygian", "lydian", "mixolydian"];
  return ["major", "dorian", "phrygian", "harmonic-minor", "melodic-minor"];
};

export const getBorrowedChords = (tonic: string, mode: ModeId = "major", includeSevenths = false): BorrowedChord[] => {
  const nativeSignatures = new Set(getHarmonicField(tonic, mode, includeSevenths).map((chord) => chordPitchClassSignature(chord.notes)));
  const borrowed = new Map<string, BorrowedChord>();
  for (const sourceMode of borrowingSources(mode)) {
    for (const chord of getHarmonicField(tonic, sourceMode, includeSevenths)) {
      const signature = chordPitchClassSignature(chord.notes);
      if (nativeSignatures.has(signature)) continue;
      const existing = borrowed.get(signature);
      const degreeInfo = degreeInfoForRoot(chord.root, tonic);
      const roman = degreeInfo
        ? romanForQuality(degreeInfo.degree, chord.quality, degreeInfo.alteration, includeSevenths ? "seventh" : undefined)
        : chord.roman;
      if (existing) {
        if (!existing.sourceModes.includes(sourceMode)) existing.sourceModes.push(sourceMode);
      } else {
        borrowed.set(signature, {
          symbol: chord.symbol,
          roman,
          notes: chord.notes,
          sourceModes: [sourceMode],
          function: degreeInfo ? degreeFunction(degreeInfo.degree) : "chromatic",
        });
      }
    }
  }
  return [...borrowed.values()];
};

export interface SecondaryDominant {
  symbol: string;
  roman: string;
  notes: string[];
  targetSymbol: string;
  targetRoman: string;
  targetDegree: number;
}

export const getSecondaryDominants = (tonic: string, mode: ModeId = "major"): SecondaryDominant[] => {
  const field = getHarmonicField(tonic, mode);
  return field
    .filter((target) => target.degree !== 1 && target.quality !== "diminished")
    .map((target) => {
      const root = transposeSpelledPitch(target.root, 4, 7);
      const parsed = parseChordSymbol(`${root}7`);
      const targetRoman = fieldRomanWithoutSeventh(target.roman);
      return {
        symbol: `${root}7`,
        roman: `V7/${targetRoman}`,
        notes: parsed?.notes ?? [],
        targetSymbol: target.symbol,
        targetRoman,
        targetDegree: target.degree,
      };
    });
};

export const secondaryDominants = getSecondaryDominants;

export interface TritoneSubstitution {
  original: string;
  symbol: string;
  root: string;
  notes: string[];
  sharedGuideTones: string[];
  resolution: string;
  roman: string;
}

export const getTritoneSubstitution = (symbol: string, tonic?: string): TritoneSubstitution | null => {
  const parsed = parseChordSymbol(symbol);
  if (!parsed?.isDominant) return null;
  const resolution = transposeSpelledPitch(parsed.root, 3, 5);
  const substituteRoot = transposeSpelledPitch(resolution, 1, 1);
  const substitute = parseChordSymbol(`${substituteRoot}7`);
  if (!substitute) return null;
  const originalPitches = new Set(parsed.notes.map((note) => pitchClassToSemitone(note)));
  const sharedGuideTones = substitute.notes.filter((note) => originalPitches.has(pitchClassToSemitone(note)));
  const resolvesToTonic = tonic !== undefined && pitchClassToSemitone(tonic) === pitchClassToSemitone(resolution);
  return {
    original: symbol,
    symbol: `${substituteRoot}7`,
    root: substituteRoot,
    notes: substitute.notes,
    sharedGuideTones,
    resolution,
    roman: resolvesToTonic ? "subV7/I" : `subV7/${resolution}`,
  };
};

export const tritoneSubstitution = getTritoneSubstitution;

export interface LocalSuggestionContext {
  tonic: string;
  mode: ModeId;
  style?: StyleId;
  enharmonic?: EnharmonicPreference;
}

export type SuggestionMood = "balanced" | "bright" | "dark" | "restless" | "warm" | "cinematic" | string;

export interface LocalSuggestionOptions {
  mood?: SuggestionMood;
  /** Accepts a normalized 0..1 value, the UI's 1..10 scale, or a 0..100 percentage. */
  complexity?: number;
}

const TRANSITIONS: Record<number, number[]> = {
  1: [4, 6, 2, 5],
  2: [5, 7],
  3: [6, 4],
  4: [5, 1, 2],
  5: [1, 6],
  6: [2, 4, 5],
  7: [1, 3],
};

const suggestionId = (technique: string, chords: string[]) =>
  `local_${technique}_${chords.join("_")}`.toLowerCase().replace(/[^a-z0-9_]+/g, "-");

const normalizeSuggestionComplexity = (complexity = 0.5) => {
  if (!Number.isFinite(complexity)) return 0.5;
  if (complexity > 10) return Math.max(0, Math.min(1, complexity / 100));
  if (complexity >= 1) return Math.max(0, Math.min(1, complexity / 10));
  return Math.max(0, Math.min(1, complexity));
};

const makeSuggestion = (
  title: string,
  description: string,
  chords: string[],
  technique: string,
  tension: number,
  confidence: number,
  explanation: string,
  tags: string[],
): HarmonicSuggestion => ({
  id: suggestionId(technique, chords),
  title,
  description,
  chords,
  source: "theory",
  technique,
  tension,
  confidence,
  tags,
  explanation,
});

const extensionStyles = new Set<StyleId>(["jazz", "bossa", "gospel", "rnb"]);

const moodTensionTarget = (mood: SuggestionMood) => {
  if (mood === "bright") return 0.28;
  if (mood === "dark") return 0.62;
  if (mood === "restless") return 0.82;
  if (mood === "warm") return 0.34;
  if (mood === "cinematic") return 0.68;
  return 0.45;
};

const goalTechniqueOrder: Record<SuggestionGoal, string[]> = {
  continue: ["functional-motion", "secondary-dominant", "modal-interchange", "tritone-substitution"],
  reharmonize: ["diatonic-reharmonization", "modal-reharmonization", "tritone-substitution", "secondary-dominant"],
  tension: ["secondary-dominant", "tritone-substitution", "modal-interchange", "functional-motion"],
  resolve: ["direct-resolution", "cadential-resolution", "functional-motion"],
  modulate: ["pivot-modulation", "direct-modulation", "modal-interchange"],
  voices: ["minimum-motion-voices", "contrary-motion-voices", "common-tone-voices"],
};

const moodTechniqueAdjustment = (mood: SuggestionMood, technique: string) => {
  if (mood === "dark" && /modal|tritone/.test(technique)) return -0.9;
  if (mood === "bright" && /functional|resolution/.test(technique)) return -0.35;
  if (mood === "restless" && /secondary|tritone|modulation/.test(technique)) return -0.9;
  if (mood === "warm" && /functional|common-tone|voices/.test(technique)) return -0.35;
  if (mood === "cinematic" && /modal|modulation/.test(technique)) return -0.9;
  return 0;
};

const styleTechniqueAdjustment = (style: StyleId | undefined, technique: string) => {
  if ((style === "jazz" || style === "bossa") && /secondary|tritone/.test(technique)) return -0.3;
  if ((style === "pop" || style === "folk" || style === "rock") && technique === "functional-motion") return -0.2;
  if ((style === "gospel" || style === "rnb") && /secondary|common-tone/.test(technique)) return -0.25;
  if (style === "cinematic" && /modal|modulation/.test(technique)) return -0.35;
  if (style === "classical" && /functional|voices|resolution/.test(technique)) return -0.25;
  return 0;
};

const rankSuggestions = (
  suggestions: HarmonicSuggestion[],
  context: LocalSuggestionContext,
  goal: SuggestionGoal,
  mood: SuggestionMood,
) => {
  const order = goalTechniqueOrder[goal];
  const tensionTarget = moodTensionTarget(mood);
  return suggestions
    .map((suggestion, index) => {
      const techniqueIndex = order.indexOf(suggestion.technique);
      return {
        suggestion,
        index,
        score: (techniqueIndex < 0 ? order.length : techniqueIndex) * 0.35
          + Math.abs(suggestion.tension - tensionTarget)
          + moodTechniqueAdjustment(mood, suggestion.technique)
          + styleTechniqueAdjustment(context.style, suggestion.technique),
      };
    })
    .sort((a, b) => a.score - b.score || b.suggestion.confidence - a.suggestion.confidence || a.index - b.index)
    .map(({ suggestion }) => suggestion);
};

const modulationSuggestions = (
  context: LocalSuggestionContext,
  mood: SuggestionMood,
  includeSevenths: boolean,
) => getRelatedTonalities(context.tonic, context.mode)
  .filter((relation) => relation.relation !== "parallel-mode")
  .sort((a, b) => {
    const colorA = mood === "cinematic" && a.relation === "chromatic-mediant" ? -1 : 0;
    const colorB = mood === "cinematic" && b.relation === "chromatic-mediant" ? -1 : 0;
    return colorA - colorB || a.distance - b.distance;
  })
  .slice(0, 4)
  .map((relation, index) => {
    const targetField = getHarmonicField(relation.tonic, relation.mode, includeSevenths);
    const tonic = targetField[0];
    const dominant = targetField[4];
    return makeSuggestion(
      `Move to ${relation.tonic} ${relation.mode}`,
      `Establish the ${relation.description.toLowerCase()} with a short cadence.`,
      dominant && tonic ? [dominant.symbol, tonic.symbol] : [relation.tonic],
      index < 2 ? "pivot-modulation" : "direct-modulation",
      relation.relation === "chromatic-mediant" ? 0.76 : 0.61,
      0.86 - index * 0.06,
      `The target is related by ${relation.relation.replaceAll("-", " ")}; its dominant-to-tonic cadence makes the new center audible.`,
      [context.style ?? "pop", "modulation", relation.relation],
    );
  });

export const getLocalSuggestions = (
  progression: string[],
  context: LocalSuggestionContext,
  goal: SuggestionGoal = "continue",
  options: LocalSuggestionOptions = {},
): HarmonicSuggestion[] => {
  const mood = options.mood ?? "balanced";
  const complexity = normalizeSuggestionComplexity(options.complexity);
  const includeSevenths = context.style !== undefined && extensionStyles.has(context.style);
  const field = getHarmonicField(context.tonic, context.mode, includeSevenths);
  if (field.length === 0) return [];
  const last = progression.at(-1);
  const analysis = last ? analyzeChord(last, context) : null;
  const degree = analysis?.degree ?? 1;
  const nextDegrees = goal === "resolve" ? [1] : TRANSITIONS[degree] ?? [1, 4, 5, 6];
  let suggestions: HarmonicSuggestion[] = nextDegrees.slice(0, 4).map((targetDegree, index) => {
    const target = field[targetDegree - 1];
    return makeSuggestion(
      targetDegree === 1 ? "Resolve home" : `Continue to ${target.roman}`,
      `A ${analysis?.function ?? "tonic"} chord commonly moves to ${target.function}.`,
      [target.symbol],
      "functional-motion",
      target.function === "dominant" ? 0.55 : target.function === "tonic" ? 0.15 : 0.35,
      0.92 - index * 0.07,
      `${analysis?.roman ?? "I"} → ${target.roman} follows a clear functional path in ${context.tonic} ${context.mode}.`,
      [context.style ?? "pop", target.function, mood],
    );
  });

  const primaryTarget = field[nextDegrees[0] - 1];
  const applied = getSecondaryDominants(context.tonic, context.mode).find((candidate) => candidate.targetDegree === primaryTarget.degree);
  if (applied) {
    suggestions.push(makeSuggestion(
      "Approach with a secondary dominant",
      `Intensify the arrival on ${primaryTarget.symbol}.`,
      [applied.symbol, primaryTarget.symbol],
      "secondary-dominant",
      0.72,
      0.86,
      `${applied.roman} briefly tonicizes ${primaryTarget.roman} before resolving.`,
      ["chromatic", "directional"],
    ));
  }

  const borrowedChords = getBorrowedChords(context.tonic, context.mode, includeSevenths)
    .filter((candidate) => [3, 4, 6, 7].includes(degreeInfoForRoot(candidate.symbol.match(/^[A-G][#b]*/)?.[0] ?? "", context.tonic)?.degree ?? 0));
  for (const borrowed of borrowedChords.slice(0, 2)) {
    suggestions.push(makeSuggestion(
      mood === "dark" || mood === "cinematic" ? "Darken with modal color" : "Add modal color",
      `Borrow ${borrowed.symbol} from ${borrowed.sourceModes[0]}.`,
      [borrowed.symbol],
      "modal-interchange",
      mood === "dark" ? 0.64 : 0.58,
      0.81,
      `${borrowed.roman} introduces parallel-mode color while retaining a recognizable tonal function.`,
      ["borrowed", borrowed.sourceModes[0], mood],
    ));
  }

  if (last) {
    const substitution = getTritoneSubstitution(last, context.tonic);
    if (substitution) {
      suggestions.push(makeSuggestion(
        "Use the tritone substitute",
        `Replace ${last} with ${substitution.symbol}.`,
        [substitution.symbol, substitution.resolution],
        "tritone-substitution",
        0.82,
        0.84,
        `${substitution.symbol} preserves the dominant guide tones and resolves chromatically to ${substitution.resolution}.`,
        ["jazz", "chromatic"],
      ));
    }
  }

  if (goal === "resolve") {
    const tonic = field[0];
    const dominant = field[4];
    suggestions = [
      makeSuggestion(
        "Resolve directly home",
        `Land on ${tonic.symbol} without adding another detour.`,
        [tonic.symbol],
        "direct-resolution",
        0.08,
        0.96,
        `${tonic.roman} is the tonal center and provides the strongest stable arrival.`,
        ["resolution", mood],
      ),
      makeSuggestion(
        "Confirm with a cadence",
        `Use ${dominant.symbol} before returning to ${tonic.symbol}.`,
        [dominant.symbol, tonic.symbol],
        "cadential-resolution",
        0.42,
        0.93,
        `${dominant.roman} -> ${tonic.roman} makes the resolution explicit.`,
        ["cadence", context.style ?? "pop"],
      ),
      ...suggestions,
    ];
  } else if (goal === "reharmonize") {
    const replacement = field.find((candidate) => candidate.function === analysis?.function && candidate.degree !== degree) ?? field[5];
    const modalReplacement = borrowedChords[0];
    const prefix = progression.slice(0, -1);
    suggestions = [
      makeSuggestion(
        "Diatonic substitution",
        `Replace the final harmony with ${replacement.symbol} while retaining its function.`,
        [...prefix, replacement.symbol],
        "diatonic-reharmonization",
        0.33,
        0.89,
        `${replacement.roman} shares the ${replacement.function} role of the original chord.`,
        ["reharmonization", context.style ?? "pop"],
      ),
      ...(modalReplacement ? [makeSuggestion(
        "Modal reharmonization",
        `Replace the final harmony with borrowed ${modalReplacement.symbol}.`,
        [...prefix, modalReplacement.symbol],
        "modal-reharmonization",
        0.63,
        0.81,
        `${modalReplacement.roman} changes the color without abandoning the current tonic.`,
        ["reharmonization", "borrowed", mood],
      )] : []),
      ...suggestions,
    ];
  } else if (goal === "modulate") {
    suggestions = modulationSuggestions(context, mood, includeSevenths);
  } else if (goal === "voices") {
    suggestions = [
      makeSuggestion(
        "Minimum-motion upper voices",
        "Keep common tones and move every other voice by the smallest practical interval.",
        [...progression],
        "minimum-motion-voices",
        0.24,
        0.94,
        "Common tones remain fixed while active voices choose the nearest chord tone in range.",
        ["voices", "smooth", context.style ?? "pop"],
      ),
      makeSuggestion(
        "Contrary-motion line",
        "Shape the upper line against the bass direction for clearer independence.",
        [...progression],
        "contrary-motion-voices",
        0.43,
        0.86,
        "Contrary motion separates the outer voices and reduces the impression of block-chord doubling.",
        ["voices", "contrary-motion", mood],
      ),
      makeSuggestion(
        "Common-tone anchor",
        "Prioritize sustained chord tones, then resolve stepwise into each new harmony.",
        [...progression],
        "common-tone-voices",
        0.31,
        0.88,
        "Anchored common tones make the inner parts singable while the changing voices provide direction.",
        ["voices", "common-tones", context.style ?? "pop"],
      ),
    ];
  }

  const seen = new Set<string>();
  const unique = suggestions.filter((suggestion) => {
    const key = `${suggestion.technique}:${suggestion.chords.join("|")}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const ranked = rankSuggestions(unique, context, goal, mood);
  const allowedTension = 0.28 + complexity * 0.72;
  const withinComplexity = ranked.filter((suggestion) => suggestion.tension <= allowedTension);
  const minimumCount = Math.min(3, ranked.length);
  const selected = [...withinComplexity];
  for (const suggestion of ranked) {
    if (selected.length >= minimumCount) break;
    if (!selected.includes(suggestion)) selected.push(suggestion);
  }
  const maximumCount = Math.max(3, Math.round(3 + complexity * 5));
  return selected.slice(0, maximumCount);
};

export const suggestLocalChords = getLocalSuggestions;

/** UI-oriented aliases that accept the project's context shape directly. */
export const getScaleNotes = (context: Pick<MusicalContext, "tonic" | "mode">) =>
  buildScale(context.tonic, context.mode);

export const getDiatonicChords = (
  context: Pick<MusicalContext, "tonic" | "mode" | "style">,
  includeSevenths = context.style === "jazz" || context.style === "bossa",
) => getHarmonicField(context.tonic, context.mode, includeSevenths);

export const generateLocalSuggestions = (
  project: Pick<StudioProject, "context" | "chords">,
  goal: SuggestionGoal = "continue",
  complexity = 50,
  mood: SuggestionMood = "balanced",
) => {
  return getLocalSuggestions(
    project.chords.map((chord) => chord.symbol),
    project.context,
    goal,
    { mood, complexity },
  );
};
