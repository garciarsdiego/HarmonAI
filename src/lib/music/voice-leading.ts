import type {
  ChordEvent,
  EnharmonicPreference,
  StudioProject,
  TimedNote,
  VoiceTrack,
} from "./types";
import {
  parseChordSymbol,
  parsePitchClass,
  pitchClassToSemitone,
  spellPitchClass,
} from "./theory";

const NATURAL_PITCH_CLASSES: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

const mod = (value: number, divisor = 12) => ((value % divisor) + divisor) % divisor;

const accidentalOffset = (accidental: string) =>
  [...accidental.replaceAll("♯", "#").replaceAll("♭", "b")].reduce(
    (sum, token) => sum + (token === "#" ? 1 : -1),
    0,
  );

export const noteToMidi = (note: string): number | null => {
  const match = note.trim().replaceAll("♯", "#").replaceAll("♭", "b").match(/^([A-Ga-g])([#b]{0,3})(-?\d+)$/);
  if (!match) return null;
  const letter = match[1].toUpperCase();
  const octave = Number(match[3]);
  return (octave + 1) * 12 + NATURAL_PITCH_CLASSES[letter] + accidentalOffset(match[2]);
};

export const midiToNote = (
  midi: number,
  preference: EnharmonicPreference = "contextual",
  contextTonic?: string,
) => {
  const pitchClass = spellPitchClass(mod(midi), preference, contextTonic);
  const parsed = parsePitchClass(pitchClass);
  if (!parsed) return `C${Math.floor(midi / 12) - 1}`;
  const natural = NATURAL_PITCH_CLASSES[parsed.letter];
  const octave = Math.floor((midi - natural - accidentalOffset(parsed.accidental)) / 12) - 1;
  return `${parsed.name}${octave}`;
};

const midiToChordSpelling = (midi: number, chordNotes: string[], contextTonic?: string) => {
  const pitchClass = mod(midi);
  const spelling = chordNotes.find((note) => pitchClassToSemitone(note) === pitchClass);
  if (!spelling) return midiToNote(midi, "contextual", contextTonic);
  const parsed = parsePitchClass(spelling);
  if (!parsed) return midiToNote(midi, "contextual", contextTonic);
  const octave = Math.floor(
    (midi - NATURAL_PITCH_CLASSES[parsed.letter] - accidentalOffset(parsed.accidental)) / 12,
  ) - 1;
  return `${parsed.name}${octave}`;
};

export interface VoiceRange {
  min: string;
  max: string;
}

export interface VoiceLeadingOptions {
  voiceCount?: number;
  ranges?: VoiceRange[];
  maxCandidatesPerChord?: number;
  maxLeap?: number;
  avoidParallelPerfects?: boolean;
  contextTonic?: string;
  enharmonic?: EnharmonicPreference;
}

export interface GeneratedVoiceNote {
  chordIndex: number;
  note: string;
  midi: number;
  start: number;
  duration: number;
}

export interface GeneratedVoice {
  index: number;
  name: string;
  notes: GeneratedVoiceNote[];
  totalMotion: number;
}

export type VoiceLeadingStrategy = "dynamic-programming" | "greedy-large-ensemble";

export interface VoiceLeadingResult {
  voices: GeneratedVoice[];
  voicings: string[][];
  midiVoicings: number[][];
  totalMotion: number;
  /** 0..1 score where 1 represents no movement and lower values represent larger average leaps. */
  motionScore: number;
  strategy: VoiceLeadingStrategy;
  violations: string[];
}

interface NormalizedChordEvent {
  symbol: string;
  beats: number;
  velocity: number;
}

interface VoicingCandidate {
  notes: number[];
  staticCost: number;
}

/** Dynamic programming is bounded because its candidate graph grows exponentially with voice count. */
export const MAX_OPTIMIZED_VOICES = 8;
/** A defensive ceiling for one synchronous generation request. Additional project tracks remain untouched. */
export const MAX_GENERATED_VOICES = 64;

const DEFAULT_RANGES: Record<number, VoiceRange[]> = {
  1: [{ min: "C4", max: "C6" }],
  2: [
    { min: "C3", max: "C5" },
    { min: "G3", max: "G5" },
  ],
  3: [
    { min: "C3", max: "G4" },
    { min: "E3", max: "C5" },
    { min: "C4", max: "G5" },
  ],
  4: [
    { min: "C2", max: "C4" },
    { min: "C3", max: "G4" },
    { min: "G3", max: "D5" },
    { min: "C4", max: "A5" },
  ],
  5: [
    { min: "C2", max: "C4" },
    { min: "G2", max: "D4" },
    { min: "C3", max: "G4" },
    { min: "G3", max: "D5" },
    { min: "C4", max: "A5" },
  ],
  6: [
    { min: "C2", max: "C4" },
    { min: "E2", max: "E4" },
    { min: "A2", max: "A4" },
    { min: "C3", max: "C5" },
    { min: "G3", max: "D5" },
    { min: "C4", max: "A5" },
  ],
};

const getRanges = (voiceCount: number, ranges?: VoiceRange[]) => {
  if (ranges?.length === voiceCount) return ranges;
  if (DEFAULT_RANGES[voiceCount]) return DEFAULT_RANGES[voiceCount];
  return Array.from({ length: voiceCount }, (_, index) => {
    const normalizedPosition = voiceCount === 1 ? 0.5 : index / (voiceCount - 1);
    const minMidi = 36 + Math.round(normalizedPosition * 36);
    return {
      min: midiToNote(minMidi, "sharps"),
      max: midiToNote(Math.min(127, minMidi + 24), "sharps"),
    };
  });
};

const pitchesInRange = (range: VoiceRange, pitchClasses: Set<number>) => {
  const min = noteToMidi(range.min);
  const max = noteToMidi(range.max);
  if (min === null || max === null || min > max) return [];
  const result: number[] = [];
  for (let midi = Math.max(0, min); midi <= Math.min(127, max); midi += 1) {
    if (pitchClasses.has(mod(midi))) result.push(midi);
  }
  return result;
};

const staticVoicingCost = (
  notes: number[],
  chordPitchClasses: number[],
  rootPitchClass: number,
  bassPitchClass?: number,
) => {
  const present = new Set(notes.map((note) => mod(note)));
  let cost = 0;
  for (const pitchClass of chordPitchClasses) {
    if (!present.has(pitchClass)) cost += pitchClass === rootPitchClass ? 7 : 4;
  }
  if (bassPitchClass !== undefined && mod(notes[0]) !== bassPitchClass) cost += 100;
  else if (bassPitchClass === undefined && mod(notes[0]) !== rootPitchClass) cost += 1.25;
  const duplicated = notes.length - present.size;
  cost += Math.max(0, duplicated - 1) * 0.8;
  for (let index = 1; index < notes.length; index += 1) {
    const gap = notes[index] - notes[index - 1];
    const comfortableGap = index === 1 ? 19 : 12;
    if (gap > comfortableGap) cost += (gap - comfortableGap) * 0.35;
  }
  return cost;
};

const generateCandidates = (
  symbol: string,
  ranges: VoiceRange[],
  maxCandidates: number,
): VoicingCandidate[] => {
  const chord = parseChordSymbol(symbol);
  if (!chord) return [];
  const pitchClasses = chord.notes
    .map((note) => pitchClassToSemitone(note))
    .filter((value): value is number => value !== null);
  const rootPitchClass = pitchClassToSemitone(chord.root);
  if (rootPitchClass === null) return [];
  const bassPitchClass = chord.bass ? pitchClassToSemitone(chord.bass) ?? undefined : undefined;
  const allowedPitchClasses = new Set(pitchClasses);
  if (bassPitchClass !== undefined) allowedPitchClasses.add(bassPitchClass);
  const choices = ranges.map((range) => pitchesInRange(range, allowedPitchClasses));
  if (choices.some((choice) => choice.length === 0)) return [];

  const generated: VoicingCandidate[] = [];
  const current: number[] = [];
  const walk = (voiceIndex: number) => {
    if (voiceIndex === choices.length) {
      const notes = [...current];
      generated.push({
        notes,
        staticCost: staticVoicingCost(notes, pitchClasses, rootPitchClass, bassPitchClass),
      });
      return;
    }
    for (const midi of choices[voiceIndex]) {
      if (voiceIndex > 0 && midi <= current[voiceIndex - 1]) continue;
      if (voiceIndex === 0 && bassPitchClass !== undefined && mod(midi) !== bassPitchClass) continue;
      const previous = current[voiceIndex - 1];
      if (voiceIndex > 1 && previous !== undefined && midi - previous > 20) continue;
      current.push(midi);
      walk(voiceIndex + 1);
      current.pop();
    }
  };
  walk(0);
  return generated
    .sort((a, b) => a.staticCost - b.staticCost || a.notes.reduce((sum, note) => sum + note, 0) - b.notes.reduce((sum, note) => sum + note, 0))
    .slice(0, maxCandidates);
};

const direction = (difference: number) => (difference === 0 ? 0 : difference > 0 ? 1 : -1);

const hasParallelPerfect = (before: number[], after: number[]) => {
  for (let low = 0; low < before.length; low += 1) {
    for (let high = low + 1; high < before.length; high += 1) {
      const beforeInterval = mod(before[high] - before[low]);
      const afterInterval = mod(after[high] - after[low]);
      const lowDirection = direction(after[low] - before[low]);
      const highDirection = direction(after[high] - before[high]);
      if (lowDirection === 0 || highDirection === 0 || lowDirection !== highDirection) continue;
      if ((beforeInterval === 0 && afterInterval === 0) || (beforeInterval === 7 && afterInterval === 7)) return true;
    }
  }
  return false;
};

const transitionCost = (
  before: number[],
  after: number[],
  options: Required<Pick<VoiceLeadingOptions, "maxLeap" | "avoidParallelPerfects">>,
) => {
  let cost = 0;
  for (let index = 0; index < before.length; index += 1) {
    const movement = Math.abs(after[index] - before[index]);
    cost += movement;
    if (movement === 0) cost -= 0.65;
    if (movement > options.maxLeap) cost += (movement - options.maxLeap) ** 2 * 0.8;
  }
  if (options.avoidParallelPerfects && hasParallelPerfect(before, after)) cost += 24;
  for (let index = 0; index < before.length - 1; index += 1) {
    if (after[index] > before[index + 1] || after[index + 1] < before[index]) cost += 2.5;
  }
  return cost;
};

const normalizeChordEvents = (chords: Array<string | ChordEvent>): NormalizedChordEvent[] =>
  chords.map((chord) =>
    typeof chord === "string"
      ? { symbol: chord, beats: 4, velocity: 0.78 }
      : { symbol: chord.symbol, beats: chord.beats, velocity: chord.velocity },
  );

const emptyResult = (
  strategy: VoiceLeadingStrategy = "dynamic-programming",
  violations: string[] = [],
): VoiceLeadingResult => ({
  voices: [],
  voicings: [],
  midiVoicings: [],
  totalMotion: 0,
  motionScore: 0,
  strategy,
  violations,
});

const calculateMotionScore = (
  totalMotion: number,
  voiceCount: number,
  transitionCount: number,
  maxLeap: number,
) => {
  if (transitionCount === 0 || totalMotion === 0) return 1;
  const referenceMotion = Math.max(1, voiceCount * transitionCount * Math.max(1, maxLeap));
  return Math.round(Math.max(0, Math.min(1, 1 - totalMotion / referenceMotion)) * 1000) / 1000;
};

const materializeResult = (
  events: NormalizedChordEvent[],
  path: number[][],
  options: VoiceLeadingOptions,
  strategy: VoiceLeadingStrategy,
  initialViolations: string[] = [],
): VoiceLeadingResult => {
  const voiceCount = path[0]?.length ?? 0;
  if (voiceCount === 0) return emptyResult(strategy, initialViolations);
  let start = 0;
  const starts = events.map((event) => {
    const result = start;
    start += event.beats;
    return result;
  });
  const parsedChords = events.map((event) => parseChordSymbol(event.symbol));
  const voices: GeneratedVoice[] = Array.from({ length: voiceCount }, (_, voiceIndex) => {
    const notes = path.map((voicing, chordIndex) => ({
      chordIndex,
      note: midiToChordSpelling(
        voicing[voiceIndex],
        parsedChords[chordIndex]?.notes ?? [],
        options.contextTonic,
      ),
      midi: voicing[voiceIndex],
      start: starts[chordIndex],
      duration: events[chordIndex].beats,
    }));
    const totalMotion = notes.slice(1).reduce((sum, note, index) => sum + Math.abs(note.midi - notes[index].midi), 0);
    return { index: voiceIndex, name: `Voice ${voiceCount - voiceIndex}`, notes, totalMotion };
  });
  const maxLeap = options.maxLeap ?? 7;
  const violationSet = new Set(initialViolations);
  for (let chordIndex = 0; chordIndex < path.length; chordIndex += 1) {
    for (let voiceIndex = 1; voiceIndex < voiceCount; voiceIndex += 1) {
      if (path[chordIndex][voiceIndex] < path[chordIndex][voiceIndex - 1]) {
        violationSet.add(`Voice crossing at chord ${chordIndex + 1}`);
      } else if (path[chordIndex][voiceIndex] === path[chordIndex][voiceIndex - 1]) {
        violationSet.add(`Voice unison at chord ${chordIndex + 1}`);
      }
    }
    if (chordIndex === 0) continue;
    if (hasParallelPerfect(path[chordIndex - 1], path[chordIndex])) {
      violationSet.add(`Parallel perfect interval at chord ${chordIndex + 1}`);
    }
    for (let voiceIndex = 0; voiceIndex < voiceCount; voiceIndex += 1) {
      const leap = Math.abs(path[chordIndex][voiceIndex] - path[chordIndex - 1][voiceIndex]);
      if (leap > maxLeap) violationSet.add(`Voice ${voiceCount - voiceIndex} exceeds the ${maxLeap}-semitone leap limit at chord ${chordIndex + 1}`);
    }
  }
  const totalMotion = voices.reduce((sum, voice) => sum + voice.totalMotion, 0);
  const voicings = path.map((voicing, chordIndex) =>
    voicing.map((midi) => midiToChordSpelling(midi, parsedChords[chordIndex]?.notes ?? [], options.contextTonic)),
  );
  return {
    voices,
    voicings,
    midiVoicings: path,
    totalMotion,
    motionScore: calculateMotionScore(totalMotion, voiceCount, Math.max(0, events.length - 1), maxLeap),
    strategy,
    violations: [...violationSet],
  };
};

const generateGreedyLargeEnsemblePath = (
  events: NormalizedChordEvent[],
  ranges: VoiceRange[],
) => {
  const path: number[][] = [];
  const violations: string[] = [];
  for (let chordIndex = 0; chordIndex < events.length; chordIndex += 1) {
    const chord = parseChordSymbol(events[chordIndex].symbol);
    if (!chord) return { path: [], violations: [`Cannot parse chord ${events[chordIndex].symbol}`] };
    const pitchClasses = new Set(
      chord.notes
        .map((note) => pitchClassToSemitone(note))
        .filter((value): value is number => value !== null),
    );
    const bassPitchClass = chord.bass ? pitchClassToSemitone(chord.bass) : null;
    if (bassPitchClass !== null) pitchClasses.add(bassPitchClass);
    const priorVoicing = path[chordIndex - 1];
    const voicing: number[] = [];
    for (let voiceIndex = 0; voiceIndex < ranges.length; voiceIndex += 1) {
      const choices = pitchesInRange(ranges[voiceIndex], pitchClasses);
      if (choices.length === 0) {
        return {
          path: [],
          violations: [`Voice ${ranges.length - voiceIndex} has no chord tone in its configured range at chord ${chordIndex + 1}`],
        };
      }
      const bassChoices = voiceIndex === 0 && bassPitchClass !== null
        ? choices.filter((midi) => mod(midi) === bassPitchClass)
        : [];
      const candidates = bassChoices.length > 0 ? bassChoices : choices;
      const min = noteToMidi(ranges[voiceIndex].min) ?? candidates[0];
      const max = noteToMidi(ranges[voiceIndex].max) ?? candidates.at(-1) ?? candidates[0];
      const initialTarget = min + ((max - min) * (voiceIndex + 1)) / (ranges.length + 1);
      const target = priorVoicing?.[voiceIndex] ?? initialTarget;
      const lowerVoice = voicing[voiceIndex - 1];
      const selected = candidates.reduce((best, candidate) => {
        const score = Math.abs(candidate - target)
          + (lowerVoice !== undefined && candidate < lowerVoice ? 80 + (lowerVoice - candidate) : 0)
          + (lowerVoice !== undefined && candidate === lowerVoice ? 8 : 0);
        const bestScore = Math.abs(best - target)
          + (lowerVoice !== undefined && best < lowerVoice ? 80 + (lowerVoice - best) : 0)
          + (lowerVoice !== undefined && best === lowerVoice ? 8 : 0);
        return score < bestScore || (score === bestScore && candidate < best) ? candidate : best;
      }, candidates[0]);
      voicing.push(selected);
    }
    path.push(voicing);
  }
  return { path, violations };
};

export const generateVoiceLeading = (
  chords: Array<string | ChordEvent>,
  options: VoiceLeadingOptions = {},
): VoiceLeadingResult => {
  const events = normalizeChordEvents(chords);
  if (events.length === 0) return emptyResult();
  const requestedValue = options.voiceCount ?? options.ranges?.length ?? 4;
  const requestedVoiceCount = Number.isFinite(requestedValue) ? Math.max(1, Math.floor(requestedValue)) : 4;
  const voiceCount = Math.min(MAX_GENERATED_VOICES, requestedVoiceCount);
  const ranges = getRanges(voiceCount, options.ranges?.slice(0, voiceCount));
  const initialViolations = requestedVoiceCount > MAX_GENERATED_VOICES
    ? [`Generation limited to ${MAX_GENERATED_VOICES} of ${requestedVoiceCount} requested voices`]
    : [];
  if (voiceCount > MAX_OPTIMIZED_VOICES) {
    const greedy = generateGreedyLargeEnsemblePath(events, ranges);
    if (greedy.path.length === 0) {
      return emptyResult("greedy-large-ensemble", [...initialViolations, ...greedy.violations]);
    }
    return materializeResult(
      events,
      greedy.path,
      options,
      "greedy-large-ensemble",
      [...initialViolations, ...greedy.violations],
    );
  }
  const maxCandidates = options.maxCandidatesPerChord ?? 96;
  const candidates = events.map((event) => generateCandidates(event.symbol, ranges, maxCandidates));
  if (candidates.some((layer) => layer.length === 0)) {
    return emptyResult("dynamic-programming", ["No complete voicing fits the configured ranges"]);
  }
  const transitionOptions = {
    maxLeap: options.maxLeap ?? 7,
    avoidParallelPerfects: options.avoidParallelPerfects ?? true,
  };

  const costs: number[][] = candidates.map((layer) => layer.map(() => Number.POSITIVE_INFINITY));
  const previous: number[][] = candidates.map((layer) => layer.map(() => -1));
  for (let index = 0; index < candidates[0].length; index += 1) {
    costs[0][index] = candidates[0][index].staticCost;
  }
  for (let layerIndex = 1; layerIndex < candidates.length; layerIndex += 1) {
    for (let currentIndex = 0; currentIndex < candidates[layerIndex].length; currentIndex += 1) {
      const current = candidates[layerIndex][currentIndex];
      for (let previousIndex = 0; previousIndex < candidates[layerIndex - 1].length; previousIndex += 1) {
        const prior = candidates[layerIndex - 1][previousIndex];
        const cost = costs[layerIndex - 1][previousIndex]
          + current.staticCost
          + transitionCost(prior.notes, current.notes, transitionOptions);
        if (cost < costs[layerIndex][currentIndex]) {
          costs[layerIndex][currentIndex] = cost;
          previous[layerIndex][currentIndex] = previousIndex;
        }
      }
    }
  }

  const finalLayer = costs.at(-1) ?? [];
  let selectedIndex = finalLayer.reduce(
    (best, value, index) => (value < (finalLayer[best] ?? Number.POSITIVE_INFINITY) ? index : best),
    0,
  );
  const path = new Array<number[]>(events.length);
  for (let layerIndex = events.length - 1; layerIndex >= 0; layerIndex -= 1) {
    path[layerIndex] = candidates[layerIndex][selectedIndex].notes;
    selectedIndex = previous[layerIndex][selectedIndex];
  }

  return materializeResult(events, path, options, "dynamic-programming", initialViolations);
};

export interface GenerateVoiceTracksOptions extends Omit<VoiceLeadingOptions, "voiceCount" | "ranges"> {
  includeBass?: boolean;
}

const rangeCenter = (range: VoiceRange) => {
  const min = noteToMidi(range.min) ?? 0;
  const max = noteToMidi(range.max) ?? min;
  return (min + max) / 2;
};

/**
 * Returns all project tracks, replacing eligible voice (and optionally bass) notes
 * with a deterministic minimum-motion realization.
 */
export const generateVoiceTracks = (
  project: Pick<StudioProject, "context" | "chords" | "tracks">,
  options: GenerateVoiceTracksOptions = {},
): VoiceTrack[] => {
  const targetTracks = project.tracks.filter(
    (track) => track.role === "voice" || (options.includeBass === true && track.role === "bass"),
  );
  if (targetTracks.length === 0 || project.chords.length === 0) return project.tracks.map((track) => ({ ...track, notes: [...track.notes] }));
  const sortedTargets = [...targetTracks].sort((a, b) => rangeCenter(a.range) - rangeCenter(b.range));
  const result = generateVoiceLeading(project.chords, {
    ...options,
    voiceCount: sortedTargets.length,
    ranges: sortedTargets.slice(0, MAX_GENERATED_VOICES).map((track) => track.range),
    contextTonic: options.contextTonic ?? project.context.tonic,
    enharmonic: options.enharmonic ?? project.context.enharmonic,
  });
  if (result.voices.length === 0) return project.tracks.map((track) => ({ ...track, notes: [...track.notes] }));
  const notesByTrack = new Map<string, TimedNote[]>();
  sortedTargets.forEach((track, index) => {
    const generated = result.voices[index];
    if (!generated) return;
    notesByTrack.set(
      track.id,
      generated.notes.map((note, chordIndex) => ({
        id: `generated_${track.id}_${chordIndex}`,
        note: note.note,
        start: note.start,
        duration: note.duration,
        velocity: project.chords[chordIndex]?.velocity ?? 0.78,
      })),
    );
  });
  return project.tracks.map((track) => ({
    ...track,
    notes: notesByTrack.get(track.id) ?? [...track.notes],
  }));
};
