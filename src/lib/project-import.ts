import { z } from "zod";
import { getNoteTuning, parseTuningNote } from "@/lib/music/tuning";
import type { StudioProject } from "@/lib/music/types";

export const MAX_PROJECT_FILE_BYTES = 5 * 1024 * 1024;

const identifier = z.string().trim().min(1).max(160).regex(/^[A-Za-z0-9_-]+$/, "IDs may contain letters, numbers, underscores, and hyphens only");
const projectName = z.string().trim().min(1).max(160);
const pitch = z.string()
  .trim()
  .refine((value) => parseTuningNote(value) !== null, "Expected a note with an octave from -1 to 9, for example C4, Bb3, C^4, or D𝄳5");
const unitValue = z.number().finite().min(0).max(1);

const timedNoteSchema = z.object({
  id: identifier,
  note: pitch,
  start: z.number().finite().min(0).max(1_000_000),
  duration: z.number().finite().min(0.0625).max(256),
  velocity: unitValue,
});

const trackSchema = z.object({
  id: identifier,
  name: z.string().trim().min(1).max(120),
  role: z.enum(["melody", "voice", "bass"]),
  instrument: z.enum(["piano", "acoustic-guitar", "clean-guitar", "distorted-guitar", "pad", "synth", "bass", "voices"]),
  notes: z.array(timedNoteSchema).max(10_000),
  volume: unitValue,
  pan: z.number().finite().min(-1).max(1),
  muted: z.boolean(),
  solo: z.boolean(),
  visible: z.boolean(),
  color: z.enum(["blue", "green", "yellow", "red"]),
  range: z.object({ min: pitch, max: pitch }),
});

const chordSchema = z.object({
  id: identifier,
  symbol: z.string().trim().min(1).max(80),
  beats: z.number().finite().positive().max(256),
  velocity: unitValue,
  inversion: z.number().int().min(0).max(12),
  voicing: z.enum(["close", "open", "drop2", "drop3"]),
  source: z.enum(["user", "library", "theory", "ai"]).optional(),
});

const recordingSchema = z.object({
  id: identifier,
  name: z.string().trim().min(1).max(120),
  blobKey: identifier,
  mimeType: z.string().trim().min(1).max(120),
  durationMs: z.number().finite().nonnegative().max(86_400_000),
  createdAt: z.string().trim().min(1).max(80),
  startBeat: z.number().finite().nonnegative().max(1_000_000),
});

const keyChangeSchema = z.object({
  id: identifier,
  beat: z.number().finite().nonnegative().max(1_000_000),
  tonic: z.string().trim().regex(/^[A-Ga-g](?:#{1,2}|b{1,2})?$/),
  mode: z.enum(["major", "dorian", "phrygian", "lydian", "mixolydian", "minor", "locrian", "harmonic-minor", "melodic-minor"]),
});

const studioProjectSchema = z.object({
  id: identifier,
  name: projectName,
  createdAt: z.string().trim().min(1).max(80),
  updatedAt: z.string().trim().min(1).max(80),
  context: z.object({
    tonic: z.string().trim().min(1).max(12),
    mode: z.enum(["major", "dorian", "phrygian", "lydian", "mixolydian", "minor", "locrian", "harmonic-minor", "melodic-minor"]),
    tempo: z.number().finite().min(30).max(260),
    meter: z.tuple([z.number().int().min(1).max(32), z.number().int().min(1).max(32)]),
    style: z.enum(["pop", "rock", "jazz", "blues", "gospel", "rnb", "classical", "bossa", "folk", "cinematic"]),
    notation: z.enum(["letters", "solfege", "roman", "nashville", "combined"]),
    temperament: z.enum(["12-tet", "just", "pythagorean", "19-tet", "24-tet"]),
    concertPitch: z.number().finite().min(380).max(480),
    enharmonic: z.enum(["contextual", "sharps", "flats"]),
    theoryDensity: z.enum(["essential", "extended", "full"]),
    swing: unitValue,
  }),
  chords: z.array(chordSchema).max(2_048),
  tracks: z.array(trackSchema).max(64),
  recordings: z.array(recordingSchema).max(256).optional(),
  keyChanges: z.array(keyChangeSchema).max(128).optional(),
  selectedChordId: identifier.nullable(),
  loop: z.object({
    enabled: z.boolean(),
    start: z.number().finite().nonnegative().max(1_000_000),
    end: z.number().finite().nonnegative().max(1_000_000),
  }),
}).superRefine((project, context) => {
  if (project.loop.end < project.loop.start) {
    context.addIssue({ code: "custom", path: ["loop", "end"], message: "Loop end must be at or after loop start" });
  }

  if (project.selectedChordId && !project.chords.some((chord) => chord.id === project.selectedChordId)) {
    context.addIssue({ code: "custom", path: ["selectedChordId"], message: "Selected chord does not exist in the chord list" });
  }

  const chordIds = new Set<string>();
  project.chords.forEach((chord, index) => {
    if (chordIds.has(chord.id)) context.addIssue({ code: "custom", path: ["chords", index, "id"], message: "Chord IDs must be unique" });
    chordIds.add(chord.id);
  });

  const trackIds = new Set<string>();
  project.tracks.forEach((track, trackIndex) => {
    if (trackIds.has(track.id)) context.addIssue({ code: "custom", path: ["tracks", trackIndex, "id"], message: "Track IDs must be unique" });
    trackIds.add(track.id);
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
    const noteIds = new Set<string>();
    track.notes.forEach((note, noteIndex) => {
      if (noteIds.has(note.id)) context.addIssue({ code: "custom", path: ["tracks", trackIndex, "notes", noteIndex, "id"], message: "Note IDs must be unique within a track" });
      noteIds.add(note.id);
      if (!getNoteTuning(note.note, project.context)) {
        context.addIssue({
          code: "custom",
          path: ["tracks", trackIndex, "notes", noteIndex, "note"],
          message: "Pitch is not available in the project's temperament",
        });
      }
    });
  });
  const keyChangeIds = new Set<string>();
  project.keyChanges?.forEach((change, index) => {
    if (keyChangeIds.has(change.id)) context.addIssue({ code: "custom", path: ["keyChanges", index, "id"], message: "Key-change IDs must be unique" });
    keyChangeIds.add(change.id);
  });
});

export type ProjectImportResult =
  | { ok: true; project: StudioProject }
  | { ok: false; error: string };

export function parseStudioProjectJson(source: string): ProjectImportResult {
  let decoded: unknown;
  try {
    decoded = JSON.parse(source);
  } catch {
    return { ok: false, error: "This file is not valid JSON." };
  }

  const candidate = decoded && typeof decoded === "object" && "project" in decoded
    ? (decoded as { project?: unknown }).project
    : decoded;
  const result = studioProjectSchema.safeParse(candidate);
  if (!result.success) {
    const issue = result.error.issues[0];
    const location = issue.path.length ? ` at ${issue.path.join(".")}` : "";
    return { ok: false, error: `Invalid HarmonAI project${location}: ${issue.message}.` };
  }

  return { ok: true, project: result.data as StudioProject };
}
