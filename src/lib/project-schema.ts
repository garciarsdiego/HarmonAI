import { z } from "zod";
import { getNoteTuning, parseTuningNote } from "@/lib/music/tuning";
import type { MusicalContext } from "@/lib/music/types";

/**
 * The version applies to portable project documents (file imports and share
 * payloads), not to the Zustand persistence envelope.
 */
export const PROJECT_SCHEMA_VERSION = 3;

export const MAX_PROJECT_CHORDS = 2_048;
export const MAX_PROJECT_TRACKS = 64;
export const MAX_PROJECT_NOTES_PER_TRACK = 10_000;

const identifier = z.string().trim().min(1).max(160)
  .regex(/^[A-Za-z0-9_-]+$/, "IDs may contain letters, numbers, underscores, and hyphens only");
const projectName = z.string().trim().min(1).max(160);
const pitch = z.string().trim().refine(
  (value) => parseTuningNote(value) !== null,
  "Expected a note with an octave from -1 to 9, for example C4, Bb3, C^4, or D𝄳5",
);
const unitValue = z.number().finite().min(0).max(1);

const mode = z.enum([
  "major", "dorian", "phrygian", "lydian", "mixolydian", "minor", "locrian",
  "harmonic-minor", "melodic-minor",
]);
const style = z.enum(["pop", "rock", "jazz", "blues", "gospel", "rnb", "classical", "bossa", "folk", "cinematic"]);
const temperament = z.enum(["12-tet", "just", "pythagorean", "19-tet", "24-tet"]);

export const MusicalContextSchema = z.object({
  tonic: z.string().trim().regex(/^[A-Ga-g](?:#{1,2}|b{1,2})?$/, "Expected a pitch class such as C, F#, or Bb")
    .transform((tonic) => `${tonic[0].toUpperCase()}${tonic.slice(1)}`),
  mode,
  tempo: z.number().finite().min(30).max(260),
  meter: z.tuple([z.number().int().min(1).max(32), z.number().int().min(1).max(32)]),
  style,
  notation: z.enum(["letters", "solfege", "roman", "nashville", "combined"]),
  temperament,
  concertPitch: z.number().finite().min(380).max(480),
  enharmonic: z.enum(["contextual", "sharps", "flats"]),
  theoryDensity: z.enum(["essential", "extended", "full"]),
  swing: unitValue,
});

const TimedNoteSchema = z.object({
  id: identifier,
  note: pitch,
  start: z.number().finite().min(0).max(1_000_000),
  duration: z.number().finite().min(0.0625).max(256),
  velocity: unitValue,
});

const TrackSchema = z.object({
  id: identifier,
  name: z.string().trim().min(1).max(120),
  role: z.enum(["melody", "voice", "bass"]),
  instrument: z.enum(["piano", "acoustic-guitar", "clean-guitar", "distorted-guitar", "pad", "synth", "bass", "voices"]),
  notes: z.array(TimedNoteSchema).max(MAX_PROJECT_NOTES_PER_TRACK),
  volume: unitValue,
  pan: z.number().finite().min(-1).max(1),
  muted: z.boolean(),
  solo: z.boolean(),
  visible: z.boolean(),
  color: z.enum(["blue", "green", "yellow", "red"]),
  range: z.object({ min: pitch, max: pitch }),
});

const ChordSchema = z.object({
  id: identifier,
  symbol: z.string().trim().min(1).max(80),
  beats: z.number().finite().positive().max(256),
  velocity: unitValue,
  inversion: z.number().int().min(0).max(12),
  voicing: z.enum(["close", "open", "drop2", "drop3"]),
  source: z.enum(["user", "library", "theory", "ai"]).optional(),
});

const RecordingSchema = z.object({
  id: identifier,
  name: z.string().trim().min(1).max(120),
  blobKey: identifier,
  mimeType: z.string().trim().min(1).max(120),
  durationMs: z.number().finite().nonnegative().max(86_400_000),
  createdAt: z.string().trim().min(1).max(80),
  startBeat: z.number().finite().nonnegative().max(1_000_000),
});

const KeyChangeSchema = z.object({
  id: identifier,
  beat: z.number().finite().nonnegative().max(1_000_000),
  tonic: z.string().trim().regex(/^[A-Ga-g](?:#{1,2}|b{1,2})?$/),
  mode,
});

export const ProjectFieldsSchema = z.object({
  id: identifier,
  /** The remote/original project identity when this is a local import. */
  sourceProjectId: identifier.optional(),
  name: projectName,
  createdAt: z.string().trim().min(1).max(80),
  updatedAt: z.string().trim().min(1).max(80),
  context: MusicalContextSchema,
  chords: z.array(ChordSchema).max(MAX_PROJECT_CHORDS),
  tracks: z.array(TrackSchema).max(MAX_PROJECT_TRACKS),
  recordings: z.array(RecordingSchema).max(256).optional(),
  keyChanges: z.array(KeyChangeSchema).max(128).optional(),
  selectedChordId: identifier.nullable(),
  loop: z.object({
    enabled: z.boolean(),
    start: z.number().finite().nonnegative().max(1_000_000),
    end: z.number().finite().nonnegative().max(1_000_000),
  }),
});

const refineProject = (project: z.infer<typeof ProjectFieldsSchema>, context: z.RefinementCtx) => {
  if (project.loop.end < project.loop.start) {
    context.addIssue({ code: "custom", path: ["loop", "end"], message: "Loop end must be at or after loop start" });
  }
  if (project.selectedChordId && !project.chords.some((chord) => chord.id === project.selectedChordId)) {
    context.addIssue({ code: "custom", path: ["selectedChordId"], message: "Selected chord does not exist in the chord list" });
  }

  const ensureUnique = (ids: string[], path: (index: number) => (string | number)[], label: string) => {
    const seen = new Set<string>();
    ids.forEach((id, index) => {
      if (seen.has(id)) context.addIssue({ code: "custom", path: path(index), message: `${label} IDs must be unique` });
      seen.add(id);
    });
  };
  ensureUnique(project.chords.map((chord) => chord.id), (index) => ["chords", index, "id"], "Chord");
  ensureUnique(project.tracks.map((track) => track.id), (index) => ["tracks", index, "id"], "Track");
  ensureUnique(project.keyChanges?.map((change) => change.id) ?? [], (index) => ["keyChanges", index, "id"], "Key-change");

  project.tracks.forEach((track, trackIndex) => {
    (["min", "max"] as const).forEach((boundary) => {
      if (!getNoteTuning(track.range[boundary], project.context)) {
        context.addIssue({
          code: "custom",
          path: ["tracks", trackIndex, "range", boundary],
          message: "Pitch is not available in the project's temperament",
        });
      }
    });
    const minimumRange = parseTuningNote(track.range.min);
    const maximumRange = parseTuningNote(track.range.max);
    if (minimumRange && maximumRange && minimumRange.midi > maximumRange.midi) {
      context.addIssue({
        code: "custom",
        path: ["tracks", trackIndex, "range", "max"],
        message: "Maximum range must be at or above minimum range",
      });
    }
    ensureUnique(track.notes.map((note) => note.id), (noteIndex) => ["tracks", trackIndex, "notes", noteIndex, "id"], "Note");
    track.notes.forEach((note, noteIndex) => {
      if (!getNoteTuning(note.note, project.context)) {
        context.addIssue({
          code: "custom",
          path: ["tracks", trackIndex, "notes", noteIndex, "note"],
          message: "Pitch is not available in the project's temperament",
        });
      }
    });
  });
};

export const StudioProjectSchema = ProjectFieldsSchema.superRefine(refineProject);

/** The common, recording-free representation used by files and share links. */
export const PortableProjectSchema = ProjectFieldsSchema.omit({ recordings: true }).superRefine(refineProject);

/** Canonical envelope for new portable project documents. */
export const ProjectDocumentSchema = z.object({
  schemaVersion: z.literal(PROJECT_SCHEMA_VERSION),
  project: PortableProjectSchema,
}).strict();

const clampFinite = (value: number, fallback: number, min: number, max: number) =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

/**
 * Store-level guard for settings updates. UI constraints are not a trust
 * boundary: pasted, restored, and programmatic values pass through here too.
 */
export const normalizeMusicalContext = (
  current: MusicalContext,
  patch: Partial<MusicalContext>,
): MusicalContext => {
  const candidate = {
    ...current,
    ...patch,
    tempo: clampFinite(patch.tempo ?? current.tempo, current.tempo, 30, 260),
    concertPitch: clampFinite(patch.concertPitch ?? current.concertPitch, current.concertPitch, 380, 480),
    swing: clampFinite(patch.swing ?? current.swing, current.swing, 0, 1),
  };
  const parsed = MusicalContextSchema.safeParse(candidate);
  return parsed.success ? parsed.data as MusicalContext : current;
};

export const validateStudioProject = (value: unknown) => StudioProjectSchema.safeParse(value);
