import type {
  AudioSettings,
  ChordEvent,
  InstrumentId,
  ModeId,
  StudioProject,
  StyleId,
} from "./types";
import { createId } from "./types";

export const TONICS = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"] as const;

export const MODES: Array<{ id: ModeId; label: string; formula: number[] }> = [
  { id: "major", label: "Major / Ionian", formula: [0, 2, 4, 5, 7, 9, 11] },
  { id: "dorian", label: "Dorian", formula: [0, 2, 3, 5, 7, 9, 10] },
  { id: "phrygian", label: "Phrygian", formula: [0, 1, 3, 5, 7, 8, 10] },
  { id: "lydian", label: "Lydian", formula: [0, 2, 4, 6, 7, 9, 11] },
  { id: "mixolydian", label: "Mixolydian", formula: [0, 2, 4, 5, 7, 9, 10] },
  { id: "minor", label: "Natural minor / Aeolian", formula: [0, 2, 3, 5, 7, 8, 10] },
  { id: "locrian", label: "Locrian", formula: [0, 1, 3, 5, 6, 8, 10] },
  { id: "harmonic-minor", label: "Harmonic minor", formula: [0, 2, 3, 5, 7, 8, 11] },
  { id: "melodic-minor", label: "Melodic minor", formula: [0, 2, 3, 5, 7, 9, 11] },
];

export const STYLES: Array<{ id: StyleId; label: string }> = [
  { id: "pop", label: "Pop" },
  { id: "rock", label: "Rock" },
  { id: "jazz", label: "Jazz" },
  { id: "blues", label: "Blues" },
  { id: "gospel", label: "Gospel" },
  { id: "rnb", label: "R&B / Soul" },
  { id: "classical", label: "Classical" },
  { id: "bossa", label: "Bossa Nova / MPB" },
  { id: "folk", label: "Folk / Country" },
  { id: "cinematic", label: "Cinematic" },
];

export const INSTRUMENTS: Array<{ id: InstrumentId; label: string }> = [
  { id: "piano", label: "Piano" },
  { id: "acoustic-guitar", label: "Acoustic guitar" },
  { id: "clean-guitar", label: "Clean guitar" },
  { id: "distorted-guitar", label: "Distorted guitar" },
  { id: "pad", label: "Pad" },
  { id: "synth", label: "Synthesizer" },
  { id: "bass", label: "Bass" },
  { id: "voices", label: "Voices" },
];

export const PROGRESSION_LIBRARY: Array<{
  id: string;
  name: string;
  style: StyleId;
  mode: ModeId;
  roman: string[];
  chordsInC: string[];
  technique: string;
}> = [
  { id: "axis", name: "Axis progression", style: "pop", mode: "major", roman: ["I", "V", "vi", "IV"], chordsInC: ["C", "G", "Am", "F"], technique: "Functional loop" },
  { id: "doo-wop", name: "Doo-wop cadence", style: "pop", mode: "major", roman: ["I", "vi", "IV", "V"], chordsInC: ["C", "Am", "F", "G"], technique: "Turnaround" },
  { id: "andalusian", name: "Andalusian cadence", style: "rock", mode: "minor", roman: ["i", "bVII", "bVI", "V"], chordsInC: ["Am", "G", "F", "E"], technique: "Descending minor" },
  { id: "ii-v-i", name: "Major ii-V-I", style: "jazz", mode: "major", roman: ["ii7", "V7", "Imaj7"], chordsInC: ["Dm7", "G7", "Cmaj7"], technique: "Perfect cadence" },
  { id: "minor-ii-v", name: "Minor ii-V-i", style: "jazz", mode: "minor", roman: ["iiø7", "V7b9", "iMaj7"], chordsInC: ["Bm7b5", "E7b9", "AmMaj7"], technique: "Minor cadence" },
  { id: "gospel-walk", name: "Gospel walk-up", style: "gospel", mode: "major", roman: ["I", "ii7", "iii7", "IVmaj7", "V7"], chordsInC: ["C", "Dm7", "Em7", "Fmaj7", "G7"], technique: "Diatonic ascent" },
  { id: "neo-soul", name: "Neo-soul color loop", style: "rnb", mode: "major", roman: ["IVmaj9", "iii7", "vi9", "V13"], chordsInC: ["Fmaj9", "Em7", "Am9", "G13"], technique: "Extended harmony" },
  { id: "bossa", name: "Bossa turnaround", style: "bossa", mode: "major", roman: ["I6/9", "VI7", "ii9", "V13"], chordsInC: ["C6/9", "A7", "Dm9", "G13"], technique: "Secondary dominant" },
  { id: "lament", name: "Chromatic lament", style: "classical", mode: "minor", roman: ["i", "V6", "bVII6", "IV6"], chordsInC: ["Am", "E/G#", "G", "D/F#"], technique: "Chromatic bass" },
  { id: "cinematic", name: "Cinematic mediants", style: "cinematic", mode: "major", roman: ["I", "bIII", "bVI", "IV"], chordsInC: ["C", "Eb", "Ab", "F"], technique: "Chromatic mediants" },
];

const channel = (instrument: InstrumentId) => ({ instrument, enabled: instrument === "piano", volume: 0.75, pan: 0 });

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  quality: "standard",
  masterVolume: 0.8,
  metronome: false,
  countIn: false,
  harmonyPattern: "block",
  patternRate: 0.5,
  channels: {
    piano: channel("piano"),
    "acoustic-guitar": channel("acoustic-guitar"),
    "clean-guitar": channel("clean-guitar"),
    "distorted-guitar": channel("distorted-guitar"),
    pad: channel("pad"),
    synth: channel("synth"),
    bass: channel("bass"),
    voices: channel("voices"),
  },
};

export const makeChord = (symbol: string, beats = 4): ChordEvent => ({
  id: createId("chord"),
  symbol,
  beats,
  velocity: 0.78,
  inversion: 0,
  voicing: "close",
  source: "user",
});

export const createDefaultProject = (): StudioProject => {
  const now = new Date().toISOString();
  return {
    id: createId("project"),
    name: "Untitled harmony",
    createdAt: now,
    updatedAt: now,
    context: {
      tonic: "C",
      mode: "major",
      tempo: 96,
      meter: [4, 4],
      style: "pop",
      notation: "combined",
      temperament: "12-tet",
      concertPitch: 440,
      enharmonic: "contextual",
      theoryDensity: "extended",
      swing: 0,
    },
    chords: [makeChord("Cmaj7"), makeChord("G/B"), makeChord("Am7"), makeChord("Fmaj7")],
    tracks: [
      {
        id: createId("track"),
        name: "Melody",
        role: "melody",
        instrument: "voices",
        notes: [],
        volume: 0.8,
        pan: 0,
        muted: false,
        solo: false,
        visible: true,
        color: "blue",
        range: { min: "C4", max: "C6" },
      },
      {
        id: createId("track"),
        name: "Voice 1",
        role: "voice",
        instrument: "voices",
        notes: [],
        volume: 0.72,
        pan: -0.12,
        muted: false,
        solo: false,
        visible: true,
        color: "green",
        range: { min: "A3", max: "A5" },
      },
      {
        id: createId("track"),
        name: "Voice 2",
        role: "voice",
        instrument: "voices",
        notes: [],
        volume: 0.72,
        pan: 0.12,
        muted: false,
        solo: false,
        visible: true,
        color: "yellow",
        range: { min: "E3", max: "E5" },
      },
      {
        id: createId("track"),
        name: "Bass",
        role: "bass",
        instrument: "bass",
        notes: [],
        volume: 0.78,
        pan: 0,
        muted: false,
        solo: false,
        visible: true,
        color: "red",
        range: { min: "E1", max: "C4" },
      },
    ],
    keyChanges: [],
    selectedChordId: null,
    loop: { enabled: true, start: 0, end: 16 },
  };
};
