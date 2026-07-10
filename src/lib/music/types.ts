export type ModeId =
  | "major"
  | "dorian"
  | "phrygian"
  | "lydian"
  | "mixolydian"
  | "minor"
  | "locrian"
  | "harmonic-minor"
  | "melodic-minor";

export type TemperamentId = "12-tet" | "just" | "pythagorean" | "19-tet" | "24-tet";
export type EnharmonicPreference = "contextual" | "sharps" | "flats";
export type NotationMode = "letters" | "solfege" | "roman" | "nashville" | "combined";
export type TheoryDensity = "essential" | "extended" | "full";
export type StyleId =
  | "pop"
  | "rock"
  | "jazz"
  | "blues"
  | "gospel"
  | "rnb"
  | "classical"
  | "bossa"
  | "folk"
  | "cinematic";

export type InstrumentId =
  | "piano"
  | "acoustic-guitar"
  | "clean-guitar"
  | "distorted-guitar"
  | "pad"
  | "synth"
  | "bass"
  | "voices";

export type AudioQuality = "standard" | "studio";
export type HarmonyPattern = "block" | "pulse" | "arpeggio-up" | "arpeggio-down" | "arpeggio-up-down";
export type VisualizerId = "circle" | "piano" | "fretboard" | "staff" | "graph";
export type SuggestionGoal = "continue" | "reharmonize" | "tension" | "resolve" | "modulate" | "voices";

export interface ChordEvent {
  id: string;
  symbol: string;
  beats: number;
  velocity: number;
  inversion: number;
  voicing: "close" | "open" | "drop2" | "drop3";
  source?: "user" | "library" | "theory" | "ai";
}

export interface TimedNote {
  id: string;
  note: string;
  start: number;
  duration: number;
  velocity: number;
}

export interface VoiceTrack {
  id: string;
  name: string;
  role: "melody" | "voice" | "bass";
  instrument: InstrumentId;
  notes: TimedNote[];
  volume: number;
  pan: number;
  muted: boolean;
  solo: boolean;
  visible: boolean;
  color: "blue" | "green" | "yellow" | "red";
  range: { min: string; max: string };
}

export interface RecordingClip {
  id: string;
  name: string;
  blobKey: string;
  mimeType: string;
  durationMs: number;
  createdAt: string;
  startBeat: number;
}

export interface KeyChange {
  id: string;
  /** Position in quarter-note beats. */
  beat: number;
  tonic: string;
  mode: ModeId;
}

export interface MusicalContext {
  tonic: string;
  mode: ModeId;
  tempo: number;
  meter: [number, number];
  style: StyleId;
  notation: NotationMode;
  temperament: TemperamentId;
  concertPitch: number;
  enharmonic: EnharmonicPreference;
  theoryDensity: TheoryDensity;
  swing: number;
}

export interface StudioProject {
  id: string;
  /** Original project identity retained after a file or share-link import. */
  sourceProjectId?: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  context: MusicalContext;
  chords: ChordEvent[];
  tracks: VoiceTrack[];
  recordings?: RecordingClip[];
  keyChanges?: KeyChange[];
  selectedChordId: string | null;
  loop: { enabled: boolean; start: number; end: number };
}

export interface HarmonicAnalysis {
  symbol: string;
  normalizedSymbol: string;
  root: string;
  bass?: string;
  notes: string[];
  intervals: string[];
  roman: string;
  nashville: string;
  degree: number | null;
  function: "tonic" | "predominant" | "dominant" | "chromatic";
  quality: string;
  compatibleScales: string[];
  tensions: string[];
  avoidNotes: string[];
  alternateSpellings: string[];
}

export interface HarmonicSuggestion {
  id: string;
  title: string;
  description: string;
  chords: string[];
  source: "theory" | "ai" | "hybrid";
  technique: string;
  tension: number;
  confidence: number;
  tags: string[];
  explanation: string;
  /** Ordered pitched notes returned when the suggestion goal is Create voices. */
  voiceNotes?: string[];
}

export interface InstrumentChannel {
  instrument: InstrumentId;
  enabled: boolean;
  volume: number;
  pan: number;
}

export interface AudioSettings {
  quality: AudioQuality;
  masterVolume: number;
  metronome: boolean;
  countIn: boolean;
  harmonyPattern: HarmonyPattern;
  /** Pattern step in quarter-note units. */
  patternRate: number;
  channels: Record<InstrumentId, InstrumentChannel>;
}

export interface ViewSettings {
  activeVisualizer: VisualizerId;
  splitVisualizer: VisualizerId | null;
  inspectorTab: "inspect" | "suggest" | "voices";
  libraryOpen: boolean;
  inspectorCollapsed: boolean;
  commandPaletteOpen: boolean;
  fretboardCapo: number;
  /** Space-separated pitches, low to high. */
  fretboardTuning: string;
}

export interface SuggestionRequestPayload {
  project: Pick<StudioProject, "name" | "context" | "chords" | "tracks" | "keyChanges">;
  goal: SuggestionGoal;
  mood: string;
  complexity: number;
  prompt?: string;
  localSuggestions: HarmonicSuggestion[];
}

export interface SavedProjectSummary {
  id: string;
  name: string;
  updatedAt: string;
  tonic: string;
  mode: ModeId;
  chordCount: number;
}

export const createId = (prefix = "item") =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
