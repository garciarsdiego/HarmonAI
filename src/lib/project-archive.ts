import { z } from "zod";
import { getRecordingBlob } from "@/lib/audio/recording-store";
import { StudioProjectSchema } from "@/lib/project-schema";
import type { StudioProject } from "@/lib/music/types";

export const PROJECT_ARCHIVE_VERSION = 1;

const ArchiveRecordingSchema = z.object({
  blobKey: z.string().min(1).max(160),
  mimeType: z.string().min(1).max(120),
  data: z.string().min(1),
}).strict();

const ProjectArchiveSchema = z.object({
  archiveVersion: z.literal(PROJECT_ARCHIVE_VERSION),
  project: StudioProjectSchema,
  recordings: z.array(ArchiveRecordingSchema).max(256),
}).strict();

export interface ArchivedRecordingBlob {
  blobKey: string;
  blob: Blob;
}

export type ProjectArchiveResult =
  | { ok: true; project: StudioProject; recordingBlobs: ArchivedRecordingBlob[] }
  | { ok: false; error: string };

const bytesToBase64 = (bytes: Uint8Array) => {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
};

const base64ToBytes = (data: string) => {
  try {
    const binary = atob(data);
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  } catch {
    return null;
  }
};

/** Creates a self-contained browser archive, including microphone take blobs. */
export const serializeProjectArchive = async (project: StudioProject) => {
  const validated = StudioProjectSchema.parse(project);
  const recordings = await Promise.all((validated.recordings ?? []).map(async (clip) => {
    const blob = await getRecordingBlob(clip.blobKey);
    if (!blob) throw new Error(`Recording '${clip.name}' is unavailable in this browser and cannot be archived.`);
    return {
      blobKey: clip.blobKey,
      mimeType: blob.type || clip.mimeType,
      data: bytesToBase64(new Uint8Array(await blob.arrayBuffer())),
    };
  }));
  return JSON.stringify({ archiveVersion: PROJECT_ARCHIVE_VERSION, project: validated, recordings });
};

export const parseProjectArchive = (value: unknown): ProjectArchiveResult => {
  const parsed = ProjectArchiveSchema.safeParse(value);
  if (!parsed.success) return { ok: false, error: "This project archive is invalid or unsupported." };
  const expected = new Map((parsed.data.project.recordings ?? []).map((clip) => [clip.blobKey, clip]));
  if (expected.size !== parsed.data.recordings.length || parsed.data.recordings.some((recording) => {
    const clip = expected.get(recording.blobKey);
    return !clip || clip.mimeType !== recording.mimeType;
  })) {
    return { ok: false, error: "This project archive has incomplete or mismatched recording data." };
  }
  const recordingBlobs: ArchivedRecordingBlob[] = [];
  for (const recording of parsed.data.recordings) {
    const bytes = base64ToBytes(recording.data);
    if (!bytes) return { ok: false, error: "This project archive contains invalid recording data." };
    recordingBlobs.push({ blobKey: recording.blobKey, blob: new Blob([bytes], { type: recording.mimeType }) });
  }
  return { ok: true, project: parsed.data.project as StudioProject, recordingBlobs };
};
