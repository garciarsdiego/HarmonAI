import { describe, expect, it } from "vitest";
import { createDefaultProject } from "@/lib/music/catalog";
import { parseStudioProjectJson } from "./project-import";

describe("parseStudioProjectJson", () => {
  it("accepts a complete HarmonAI project", () => {
    const project = createDefaultProject();
    project.keyChanges = [{ id: "modulation", beat: 8, tonic: "G", mode: "major" }];
    const result = parseStudioProjectJson(JSON.stringify(project));

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.project.name).toBe(project.name);
      expect(result.project.keyChanges).toEqual(project.keyChanges);
    }
  });

  it("accepts an export wrapper containing a project", () => {
    const project = createDefaultProject();
    const result = parseStudioProjectJson(JSON.stringify({ project }));

    expect(result.ok).toBe(true);
  });

  it("omits recording metadata because a JSON file cannot contain its IndexedDB blobs", () => {
    const project = createDefaultProject();
    project.recordings = [{
      id: "recording_1",
      name: "Browser-local take",
      blobKey: "blob_1",
      mimeType: "audio/webm",
      durationMs: 200,
      createdAt: new Date().toISOString(),
      startBeat: 0,
    }];
    const result = parseStudioProjectJson(JSON.stringify(project));

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.project.recordings).toBeUndefined();
      expect(result.recordingsOmitted).toBe(true);
    }
  });

  it("restores recordings only from a self-contained project archive", () => {
    const project = createDefaultProject();
    project.recordings = [{
      id: "recording_1",
      name: "Take 1",
      blobKey: "recording_1",
      mimeType: "audio/webm",
      durationMs: 1_000,
      createdAt: "2026-01-01T00:00:00.000Z",
      startBeat: 0,
    }];
    const result = parseStudioProjectJson(JSON.stringify({
      archiveVersion: 1,
      project,
      recordings: [{ blobKey: "recording_1", mimeType: "audio/webm", data: btoa("recording-data") }],
    }));

    expect(result).toMatchObject({ ok: true, recordingsOmitted: false });
    if (!result.ok) return;
    expect(result.project.recordings).toHaveLength(1);
    expect(result.recordingBlobs).toHaveLength(1);
    expect(result.recordingBlobs?.[0].blob.type).toBe("audio/webm");
  });

  it("validates the versioned canonical project document", () => {
    const project = createDefaultProject();
    const result = parseStudioProjectJson(JSON.stringify({ schemaVersion: 3, project }));

    expect(result).toMatchObject({ ok: true, recordingsOmitted: false });
  });

  it("rejects unsupported versioned project documents", () => {
    const result = parseStudioProjectJson(JSON.stringify({ schemaVersion: 99, project: createDefaultProject() }));
    expect(result).toEqual({ ok: false, error: "Unsupported HarmonAI project schema version: 99." });
  });

  it("returns a direct error for malformed JSON", () => {
    expect(parseStudioProjectJson("{not-json")).toEqual({
      ok: false,
      error: "This file is not valid JSON.",
    });
  });

  it("rejects invalid note pitches with a precise path", () => {
    const project = createDefaultProject();
    project.tracks[0].notes.push({ id: "note_bad", note: "H4", start: 0, duration: 1, velocity: 0.8 });
    const result = parseStudioProjectJson(JSON.stringify(project));

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("tracks.0.notes.0.note");
  });

  it("rejects references to a missing selected chord", () => {
    const project = { ...createDefaultProject(), selectedChordId: "chord_missing" };
    const result = parseStudioProjectJson(JSON.stringify(project));

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("selectedChordId");
  });

  it("accepts quarter-tone notes in a 24-TET project", () => {
    const project = createDefaultProject();
    project.context.temperament = "24-tet";
    project.tracks[0].notes = [{ id: "note_micro", note: "C𝄲4", start: 0, duration: 1, velocity: 0.8 }];

    expect(parseStudioProjectJson(JSON.stringify(project)).ok).toBe(true);
  });

  it("rejects quarter-tone notes when the project temperament cannot render them", () => {
    const project = createDefaultProject();
    project.context.temperament = "12-tet";
    project.tracks[0].notes = [{ id: "note_micro", note: "Dv4", start: 0, duration: 1, velocity: 0.8 }];
    const result = parseStudioProjectJson(JSON.stringify(project));

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("project's temperament");
  });

  it("rejects an inverted track range", () => {
    const project = createDefaultProject();
    project.tracks[0].range = { min: "C7", max: "C3" };
    const result = parseStudioProjectJson(JSON.stringify(project));

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Maximum range must be at or above");
  });
});
