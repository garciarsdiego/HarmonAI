import { describe, expect, it } from "vitest";
import { Midi } from "@tonejs/midi";

import { createDefaultProject } from "@/lib/music/catalog";

import {
  createMidiBytes,
  encodePcm16Wav,
  renderProjectWav,
  serializeMusicXml,
  serializeProjectJson,
} from "./project-export";

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.slice(start, start + length));

describe("project file exporters", () => {
  it("round-trips the project JSON shape", () => {
    const project = createDefaultProject();
    expect(JSON.parse(serializeProjectJson(project))).toMatchObject({ id: project.id, name: project.name });
  });

  it("creates a standard MIDI header and tracks", () => {
    const bytes = createMidiBytes(createDefaultProject());
    expect(ascii(bytes, 0, 4)).toBe("MThd");
    expect(bytes.length).toBeGreaterThan(40);
  });

  it("writes pitch-bend automation for microtonal MIDI", () => {
    const project = createDefaultProject();
    project.context.temperament = "24-tet";
    project.tracks[0].notes = [{ id: "quarter", note: "C^4", start: 0, duration: 1, velocity: 0.8 }];
    const parsed = new Midi(createMidiBytes(project));
    expect(parsed.tracks.some((track) => track.pitchBends.some((bend) => Math.abs(bend.value) > 0.01))).toBe(true);
  });

  it("serializes harmony and voice parts as MusicXML", () => {
    const project = createDefaultProject();
    project.tracks[0].notes = [{ id: "melody", note: "E4", start: 0, duration: 1, velocity: 0.8 }];
    const xml = serializeMusicXml(project);
    expect(xml).toContain('<score-partwise version="4.0">');
    expect(xml).toContain("<harmony>");
    expect(xml).toContain("<part-name>Melody</part-name>");
    expect(xml).toContain("<step>E</step>");
  });

  it("encodes PCM and the lightweight project renderer as RIFF WAV", () => {
    const silent = encodePcm16Wav([new Float32Array(8), new Float32Array(8)], 8_000);
    expect(ascii(silent, 0, 4)).toBe("RIFF");
    expect(ascii(silent, 8, 4)).toBe("WAVE");
    expect(new DataView(silent.buffer).getUint16(22, true)).toBe(2);

    const project = createDefaultProject();
    project.chords = [{ ...project.chords[0], beats: 0.25 }];
    project.tracks = [];
    project.loop = { enabled: false, start: 0, end: 0.25 };
    const rendered = renderProjectWav(project, { sampleRate: 8_000, tailSeconds: 0, maxDurationSeconds: 1 });
    expect(ascii(rendered, 0, 4)).toBe("RIFF");
    expect(rendered.length).toBeGreaterThan(44);
  });

  it("renders measurably different Standard and Studio timbres", () => {
    const project = createDefaultProject();
    project.chords = [{ ...project.chords[0], beats: 0.25 }];
    project.tracks = [];
    const standard = renderProjectWav(project, { sampleRate: 8_000, tailSeconds: 0, maxDurationSeconds: 1, quality: "standard" });
    const studio = renderProjectWav(project, { sampleRate: 8_000, tailSeconds: 0, maxDurationSeconds: 1, quality: "studio" });
    expect(studio).not.toEqual(standard);
  });
});
