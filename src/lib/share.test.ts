import { compressToEncodedURIComponent } from "lz-string";
import { describe, expect, it } from "vitest";
import { createDefaultProject } from "./music/catalog";
import {
  decodeProject,
  encodeProject,
  MAX_DECOMPRESSED_SHARE_LENGTH,
  MAX_ENCODED_SHARE_LENGTH,
  SHARE_FORMAT_VERSION,
} from "./share";

describe("versioned project share links", () => {
  it("round-trips a validated portable snapshot and excludes local recordings", () => {
    const project = createDefaultProject();
    project.keyChanges = [{ id: "modulation", beat: 8, tonic: "G", mode: "mixolydian" }];
    project.recordings = [{
      id: "recording_1",
      name: "Local take",
      blobKey: "private_blob_key",
      mimeType: "audio/webm",
      durationMs: 1_000,
      createdAt: new Date().toISOString(),
      startBeat: 0,
    }];
    const decoded = decodeProject(encodeProject(project));
    expect(decoded).toMatchObject({ id: project.id, name: project.name, context: project.context });
    expect(decoded?.recordings).toBeUndefined();
    expect(decoded?.keyChanges).toEqual(project.keyChanges);
  });

  it("shares an imported project's source identity instead of its transient local ID", () => {
    const project = { ...createDefaultProject(), id: "local_import_copy", sourceProjectId: "original_shared_project" };
    const decoded = decodeProject(encodeProject(project));

    expect(decoded?.id).toBe("original_shared_project");
    expect(decoded?.sourceProjectId).toBe("original_shared_project");
  });

  it("migrates raw and version-one legacy projects with safe defaults", () => {
    const legacy = {
      id: "legacy_project",
      name: "Legacy",
      context: { tonic: "D", mode: "minor", tempo: 82 },
      chords: [{ symbol: "Dm" }, { symbol: "A7", beats: 2 }],
    };
    for (const payload of [legacy, { version: 1, project: legacy }]) {
      const decoded = decodeProject(compressToEncodedURIComponent(JSON.stringify(payload)));
      expect(decoded).toMatchObject({
        id: "legacy_project",
        name: "Legacy",
        context: { tonic: "D", mode: "minor", tempo: 82, temperament: "12-tet" },
      });
      expect(decoded?.chords.map((chord) => chord.symbol)).toEqual(["Dm", "A7"]);
      expect(decoded?.loop.end).toBe(6);
    }
  });

  it("rejects malformed, unsupported, or schema-invalid payloads", () => {
    expect(decodeProject("not-compressed-json")).toBeNull();
    expect(decodeProject(compressToEncodedURIComponent(JSON.stringify({ version: SHARE_FORMAT_VERSION + 1, project: {} })))).toBeNull();
    expect(decodeProject(compressToEncodedURIComponent(JSON.stringify({
      version: SHARE_FORMAT_VERSION,
      project: { name: "Missing required fields" },
    })))).toBeNull();
  });

  it("enforces compressed and decompressed size limits before importing", () => {
    expect(decodeProject("x".repeat(MAX_ENCODED_SHARE_LENGTH + 1))).toBeNull();
    const compressedBomb = compressToEncodedURIComponent("x".repeat(MAX_DECOMPRESSED_SHARE_LENGTH + 1));
    expect(compressedBomb.length).toBeLessThan(MAX_ENCODED_SHARE_LENGTH);
    expect(decodeProject(compressedBomb)).toBeNull();
  });

  it("refuses to encode a project that violates the portable schema", () => {
    const project = createDefaultProject();
    project.chords[0].beats = -1;
    expect(() => encodeProject(project)).toThrow();
  });
});
