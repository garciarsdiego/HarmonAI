import { PROJECT_SCHEMA_VERSION, ProjectDocumentSchema, validateStudioProject } from "@/lib/project-schema";
import { parseProjectArchive, type ArchivedRecordingBlob } from "@/lib/project-archive";
import type { StudioProject } from "@/lib/music/types";

export const MAX_PROJECT_FILE_BYTES = 50 * 1024 * 1024;

export type ProjectImportResult =
  | { ok: true; project: StudioProject; recordingsOmitted: boolean; recordingBlobs?: ArchivedRecordingBlob[] }
  | { ok: false; error: string };

/**
 * Validates both legacy bare exports and the versioned portable envelope.
 * Recording metadata is deliberately omitted: JSON/share files do not contain
 * the IndexedDB blobs, so treating those entries as restored recordings would
 * create broken takes in a different browser.
 */
export function parseStudioProjectJson(source: string): ProjectImportResult {
  let decoded: unknown;
  try {
    decoded = JSON.parse(source);
  } catch {
    return { ok: false, error: "This file is not valid JSON." };
  }

  if (decoded && typeof decoded === "object" && "archiveVersion" in decoded) {
    const archive = parseProjectArchive(decoded);
    return archive.ok
      ? { ok: true, project: archive.project, recordingsOmitted: false, recordingBlobs: archive.recordingBlobs }
      : archive;
  }

  const envelope = decoded && typeof decoded === "object" && "project" in decoded
    ? decoded as { schemaVersion?: unknown; project?: unknown }
    : null;
  if (envelope?.schemaVersion !== undefined) {
    if (envelope.schemaVersion !== PROJECT_SCHEMA_VERSION) {
      return { ok: false, error: `Unsupported HarmonAI project schema version: ${String(envelope.schemaVersion)}.` };
    }
    const document = ProjectDocumentSchema.safeParse(envelope);
    if (!document.success) return invalidProjectError(document.error.issues[0]);
    return { ok: true, project: document.data.project as StudioProject, recordingsOmitted: false };
  }

  const candidate = envelope ? envelope.project : decoded;
  const result = validateStudioProject(candidate);
  if (!result.success) return invalidProjectError(result.error.issues[0]);
  const { recordings, ...project } = result.data;
  return { ok: true, project: project as StudioProject, recordingsOmitted: Boolean(recordings?.length) };
}

const invalidProjectError = (issue: { path: PropertyKey[]; message: string }): ProjectImportResult => {
  const location = issue.path.length ? ` at ${issue.path.join(".")}` : "";
  return { ok: false, error: `Invalid HarmonAI project${location}: ${issue.message}.` };
};
