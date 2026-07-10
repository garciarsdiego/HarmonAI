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

  it("uses the active modulation context for every expressive track note", () => {
    const project = createDefaultProject();
    project.chords = [];
    project.context.temperament = "just";
    project.keyChanges = [{ id: "to-g", beat: 1, tonic: "G", mode: "major" }];
    project.tracks = [project.tracks[0]];
    project.tracks[0].notes = [
      { id: "before-modulation", note: "C4", start: 0, duration: 0.5, velocity: 0.8 },
      { id: "after-modulation", note: "C4", start: 2, duration: 0.5, velocity: 0.8 },
    ];

    const parsed = new Midi(createMidiBytes(project));
    const melody = parsed.tracks.find((track) => track.name === "Melody");
    const bends = melody?.pitchBends
      .map((bend) => bend.value)
      .filter((bend) => Math.abs(bend) > 0.001) ?? [];
    expect(new Set(bends.map((bend) => Math.round(bend * 10_000))).size).toBe(2);
  });

  it("rejects expressive MIDI when independent pitch-bend channels are exhausted", () => {
    const project = createDefaultProject();
    project.chords = [];
    project.context.temperament = "24-tet";
    project.tracks = [project.tracks[0]];
    project.tracks[0].notes = Array.from({ length: 16 }, (_, index) => ({
      id: `overlap-${index}`,
      note: index % 2 === 0 ? "C^4" : "Ev4",
      start: 0,
      duration: 1,
      velocity: 0.8,
    }));

    expect(() => createMidiBytes(project)).toThrow(/independent pitch-bend channels/i);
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

  it("preserves overlapping MusicXML notes in independent voices", () => {
    const project = createDefaultProject();
    project.tracks = [project.tracks[0]];
    project.tracks[0].notes = [
      { id: "long", note: "C4", start: 0, duration: 3, velocity: 0.8 },
      { id: "inside", note: "E4", start: 1, duration: 1, velocity: 0.8 },
    ];

    const xml = serializeMusicXml(project);
    expect(xml).toContain("<step>C</step>");
    expect(xml).toContain("<step>E</step>");
    expect(xml).toContain("<backup><duration>1920</duration></backup>");
    expect(xml).toContain("<voice>2</voice>");
  });

  it("writes 24-TET spellings as fractional MusicXML alterations", () => {
    const project = createDefaultProject();
    project.tracks = [project.tracks[0]];
    project.tracks[0].notes = [{ id: "quarter", note: "C^4", start: 0, duration: 1, velocity: 0.8 }];

    const xml = serializeMusicXml(project);
    expect(xml).toContain("<step>C</step><alter>0.5</alter><octave>4</octave>");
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
