import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from "lz-string";
import { z } from "zod";
import { PROJECT_SCHEMA_VERSION, PortableProjectSchema as CanonicalPortableProjectSchema } from "@/lib/project-schema";
import type { StudioProject } from "@/lib/music/types";

export const SHARE_FORMAT_VERSION = PROJECT_SCHEMA_VERSION;
export const MAX_ENCODED_SHARE_LENGTH = 120_000;
export const MAX_DECOMPRESSED_SHARE_LENGTH = 1_000_000;
export const MAX_SHARE_CHORDS = 256;
export const MAX_SHARE_TRACKS = 64;
export const MAX_SHARE_NOTES_PER_TRACK = 4_096;

const ModeSchema = z.enum([
  "major", "dorian", "phrygian", "lydian", "mixolydian", "minor", "locrian",
  "harmonic-minor", "melodic-minor",
]);
const StyleSchema = z.enum(["pop", "rock", "jazz", "blues", "gospel", "rnb", "classical", "bossa", "folk", "cinematic"]);
const NotationSchema = z.enum(["letters", "solfege", "roman", "nashville", "combined"]);
const TemperamentSchema = z.enum(["12-tet", "just", "pythagorean", "19-tet", "24-tet"]);
const EnharmonicSchema = z.enum(["contextual", "sharps", "flats"]);
const DensitySchema = z.enum(["essential", "extended", "full"]);
const InstrumentSchema = z.enum(["piano", "acoustic-guitar", "clean-guitar", "distorted-guitar", "pad", "synth", "bass", "voices"]);
const RoleSchema = z.enum(["melody", "voice", "bass"]);
const ColorSchema = z.enum(["blue", "green", "yellow", "red"]);
const SourceSchema = z.enum(["user", "library", "theory", "ai"]);
const VoicingSchema = z.enum(["close", "open", "drop2", "drop3"]);
const IdentifierSchema = z.string().trim().min(1).max(120);
const DateSchema = z.string().datetime({ offset: true });
const PitchClassSchema = z.string().trim().regex(/^[A-Ga-g](?:#{1,3}|b{1,3})?$/).max(8);
const NoteNameSchema = z.string().trim().regex(/^[A-Ga-g](?:[#b^v]{0,3}|[♯♭𝄲𝄳]{0,3})-?\d+$/).max(16);

const ChordSchema = z.object({
  id: IdentifierSchema,
  symbol: z.string().trim().min(1).max(40),
  beats: z.number().finite().positive().max(256),
  velocity: z.number().finite().min(0).max(1),
  inversion: z.number().int().min(0).max(6),
  voicing: VoicingSchema,
  source: SourceSchema.optional(),
}).strict();

const TimedNoteSchema = z.object({
  id: IdentifierSchema,
  note: NoteNameSchema,
  start: z.number().finite().min(0).max(1_000_000),
  duration: z.number().finite().positive().max(100_000),
  velocity: z.number().finite().min(0).max(1),
}).strict();

const KeyChangeSchema = z.object({
  id: IdentifierSchema,
  beat: z.number().finite().min(0).max(1_000_000),
  tonic: PitchClassSchema,
  mode: ModeSchema,
}).strict();

const TrackSchema = z.object({
  id: IdentifierSchema,
  name: z.string().trim().min(1).max(80),
  role: RoleSchema,
  instrument: InstrumentSchema,
  notes: z.array(TimedNoteSchema).max(MAX_SHARE_NOTES_PER_TRACK),
  volume: z.number().finite().min(0).max(1),
  pan: z.number().finite().min(-1).max(1),
  muted: z.boolean(),
  solo: z.boolean(),
  visible: z.boolean(),
  color: ColorSchema,
  range: z.object({ min: NoteNameSchema, max: NoteNameSchema }).strict(),
}).strict();

const MusicalContextSchema = z.object({
  tonic: PitchClassSchema.transform((tonic) => `${tonic[0].toUpperCase()}${tonic.slice(1)}`),
  mode: ModeSchema,
  tempo: z.number().finite().min(20).max(400),
  meter: z.tuple([
    z.number().int().min(1).max(32),
    z.number().int().min(1).max(32),
  ]),
  style: StyleSchema,
  notation: NotationSchema,
  temperament: TemperamentSchema,
  concertPitch: z.number().finite().min(380).max(480),
  enharmonic: EnharmonicSchema,
  theoryDensity: DensitySchema,
  swing: z.number().finite().min(0).max(1),
}).strict();

export const PortableProjectSchema = z.object({
  id: IdentifierSchema,
  sourceProjectId: IdentifierSchema.optional(),
  name: z.string().trim().min(1).max(120),
  createdAt: DateSchema,
  updatedAt: DateSchema,
  context: MusicalContextSchema,
  chords: z.array(ChordSchema).max(MAX_SHARE_CHORDS),
  tracks: z.array(TrackSchema).max(MAX_SHARE_TRACKS),
  keyChanges: z.array(KeyChangeSchema).max(128).optional(),
  selectedChordId: IdentifierSchema.nullable(),
  loop: z.object({
    enabled: z.boolean(),
    start: z.number().finite().min(0).max(1_000_000),
    end: z.number().finite().min(0).max(1_000_000),
  }).strict(),
}).strict().superRefine((project, context) => {
  if (project.loop.end < project.loop.start) {
    context.addIssue({ code: "custom", path: ["loop", "end"], message: "Loop end must not precede loop start." });
  }
  if (project.selectedChordId !== null && !project.chords.some((chord) => chord.id === project.selectedChordId)) {
    context.addIssue({ code: "custom", path: ["selectedChordId"], message: "Selected chord must exist in the project." });
  }
  const keyChangeIds = new Set<string>();
  project.keyChanges?.forEach((change, index) => {
    if (keyChangeIds.has(change.id)) context.addIssue({ code: "custom", path: ["keyChanges", index, "id"], message: "Key-change IDs must be unique." });
    keyChangeIds.add(change.id);
  });
});

const ShareEnvelopeSchema = z.object({
  version: z.literal(SHARE_FORMAT_VERSION),
  project: PortableProjectSchema,
}).strict();

/** Version 2 links remain decodable during the transition to the shared document version. */
const VersionTwoShareEnvelopeSchema = z.object({
  version: z.literal(2),
  project: PortableProjectSchema,
}).strict();

const LegacyNoteSchema = z.object({
  id: z.string().optional(),
  note: z.string(),
  start: z.number().optional(),
  duration: z.number().optional(),
  velocity: z.number().optional(),
}).passthrough();

const LegacyTrackSchema = z.object({
  id: z.string().optional(),
  name: z.string().optional(),
  role: RoleSchema.optional(),
  instrument: InstrumentSchema.optional(),
  notes: z.array(LegacyNoteSchema).max(MAX_SHARE_NOTES_PER_TRACK).optional(),
  volume: z.number().optional(),
  pan: z.number().optional(),
  muted: z.boolean().optional(),
  solo: z.boolean().optional(),
  visible: z.boolean().optional(),
  color: ColorSchema.optional(),
  range: z.object({ min: z.string(), max: z.string() }).passthrough().optional(),
}).passthrough();

const LegacyProjectSchema = z.object({
  id: z.string().optional(),
  name: z.string().optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  context: z.object({
    tonic: z.string().optional(),
    mode: ModeSchema.optional(),
    tempo: z.number().optional(),
    meter: z.tuple([z.number(), z.number()]).optional(),
    style: StyleSchema.optional(),
    notation: NotationSchema.optional(),
    temperament: TemperamentSchema.optional(),
    concertPitch: z.number().optional(),
    enharmonic: EnharmonicSchema.optional(),
    theoryDensity: DensitySchema.optional(),
    swing: z.number().optional(),
  }).passthrough().optional(),
  chords: z.array(z.object({
    id: z.string().optional(),
    symbol: z.string(),
    beats: z.number().optional(),
    velocity: z.number().optional(),
    inversion: z.number().optional(),
    voicing: VoicingSchema.optional(),
    source: SourceSchema.optional(),
  }).passthrough()).max(MAX_SHARE_CHORDS),
  tracks: z.array(LegacyTrackSchema).max(MAX_SHARE_TRACKS).optional(),
  selectedChordId: z.string().nullable().optional(),
  loop: z.object({ enabled: z.boolean().optional(), start: z.number().optional(), end: z.number().optional() }).passthrough().optional(),
}).passthrough();

const validDateOr = (value: string | undefined, fallback: string) =>
  DateSchema.safeParse(value).success ? value! : fallback;

const migrateLegacyProject = (value: unknown): StudioProject | null => {
  const parsed = LegacyProjectSchema.safeParse(value);
  if (!parsed.success) return null;
  const legacy = parsed.data;
  const now = new Date().toISOString();
  const context = legacy.context ?? {};
  const chords = legacy.chords.map((chord, index) => ({
    id: chord.id?.trim() || `shared_chord_${index + 1}`,
    symbol: chord.symbol.trim(),
    beats: chord.beats ?? 4,
    velocity: chord.velocity ?? 0.78,
    inversion: chord.inversion ?? 0,
    voicing: chord.voicing ?? "close" as const,
    source: chord.source ?? "user" as const,
  }));
  const tracks = (legacy.tracks ?? []).map((track, trackIndex) => {
    const role = track.role ?? "voice";
    return {
      id: track.id?.trim() || `shared_track_${trackIndex + 1}`,
      name: track.name?.trim() || `Voice ${trackIndex + 1}`,
      role,
      instrument: track.instrument ?? (role === "bass" ? "bass" as const : "voices" as const),
      notes: (track.notes ?? []).map((note, noteIndex) => ({
        id: note.id?.trim() || `shared_note_${trackIndex + 1}_${noteIndex + 1}`,
        note: note.note.trim(),
        start: note.start ?? 0,
        duration: note.duration ?? 1,
        velocity: note.velocity ?? 0.78,
      })),
      volume: track.volume ?? 0.75,
      pan: track.pan ?? 0,
      muted: track.muted ?? false,
      solo: track.solo ?? false,
      visible: track.visible ?? true,
      color: track.color ?? (["blue", "green", "yellow", "red"] as const)[trackIndex % 4],
      range: track.range ?? { min: role === "bass" ? "E1" : "C3", max: role === "bass" ? "C4" : "C6" },
    };
  });
  const selectedChordId = legacy.selectedChordId && chords.some((chord) => chord.id === legacy.selectedChordId)
    ? legacy.selectedChordId
    : null;
  const duration = chords.reduce((sum, chord) => sum + chord.beats, 0);
  const migrated = PortableProjectSchema.safeParse({
    id: legacy.id?.trim() || "shared_project",
    name: legacy.name?.trim() || "Shared harmony",
    createdAt: validDateOr(legacy.createdAt, now),
    updatedAt: validDateOr(legacy.updatedAt, now),
    context: {
      tonic: context.tonic ?? "C",
      mode: context.mode ?? "major",
      tempo: context.tempo ?? 96,
      meter: context.meter ?? [4, 4],
      style: context.style ?? "pop",
      notation: context.notation ?? "combined",
      temperament: context.temperament ?? "12-tet",
      concertPitch: context.concertPitch ?? 440,
      enharmonic: context.enharmonic ?? "contextual",
      theoryDensity: context.theoryDensity ?? "extended",
      swing: context.swing ?? 0,
    },
    chords,
    tracks,
    selectedChordId,
    loop: {
      enabled: legacy.loop?.enabled ?? true,
      start: legacy.loop?.start ?? 0,
      end: legacy.loop?.end ?? duration,
    },
  });
  return migrated.success ? migrated.data : null;
};

const portableSnapshot = (project: StudioProject) => ({
  // A shared copy should retain its original lineage rather than exposing the
  // transient local ID generated when it was imported into this browser.
  id: project.sourceProjectId ?? project.id,
  sourceProjectId: project.sourceProjectId,
  name: project.name,
  createdAt: project.createdAt,
  updatedAt: project.updatedAt,
  context: project.context,
  chords: project.chords,
  tracks: project.tracks,
  keyChanges: project.keyChanges,
  selectedChordId: project.selectedChordId,
  loop: project.loop,
});

export const encodeProject = (project: StudioProject) => {
  const snapshot = portableSnapshot(project);
  // Keep the share-specific size limits, but make the canonical document the
  // authoritative domain contract for project content.
  CanonicalPortableProjectSchema.parse(snapshot);
  const envelope = ShareEnvelopeSchema.parse({
    version: SHARE_FORMAT_VERSION,
    project: snapshot,
  });
  const encoded = compressToEncodedURIComponent(JSON.stringify(envelope));
  if (encoded.length > MAX_ENCODED_SHARE_LENGTH) {
    throw new RangeError("The project is too large for a safe share link. Export the project file instead.");
  }
  return encoded;
};

export const decodeProject = (encoded: string): StudioProject | null => {
  if (typeof encoded !== "string" || encoded.length === 0 || encoded.length > MAX_ENCODED_SHARE_LENGTH) return null;
  try {
    const raw = decompressFromEncodedURIComponent(encoded);
    if (!raw || raw.length > MAX_DECOMPRESSED_SHARE_LENGTH) return null;
    const candidate: unknown = JSON.parse(raw);
    const current = ShareEnvelopeSchema.safeParse(candidate);
    if (current.success && CanonicalPortableProjectSchema.safeParse(current.data.project).success) return current.data.project as StudioProject;
    if (candidate && typeof candidate === "object" && "version" in candidate) {
      const versioned = candidate as { version?: unknown; project?: unknown };
      const versionTwo = VersionTwoShareEnvelopeSchema.safeParse(candidate);
      if (versionTwo.success && CanonicalPortableProjectSchema.safeParse(versionTwo.data.project).success) {
        return versionTwo.data.project as StudioProject;
      }
      if (versioned.version === 1) return migrateLegacyProject(versioned.project);
      return null;
    }
    return migrateLegacyProject(candidate);
  } catch {
    return null;
  }
};

export const createShareUrl = (project: StudioProject) => {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = `share=${encodeProject(project)}`;
  return url.toString();
};
