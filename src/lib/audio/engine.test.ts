import { describe, expect, it } from "vitest";

import { createDefaultProject, DEFAULT_AUDIO_SETTINGS } from "@/lib/music/catalog";

import {
  compileProjectAudio,
  getProjectDurationBeats,
  midiToFrequency,
  resolveChordMidiNotes,
} from "./engine";

describe("audio project compiler", () => {
  it("resolves inversions, voicings, and slash bass notes", () => {
    const slashChord = resolveChordMidiNotes("G/B", { octave: 3 });
    expect(slashChord.length).toBeGreaterThanOrEqual(3);
    expect(slashChord[0] % 12).toBe(11);

    const close = resolveChordMidiNotes("Cmaj7", { octave: 3, inversion: 0 });
    const inverted = resolveChordMidiNotes("Cmaj7", { octave: 3, inversion: 1 });
    expect(inverted[0]).toBe(close[1]);
    expect(inverted.at(-1)).toBe(close[0] + 12);

    // 6/9 is a chord quality, not a slash-bass suffix.
    expect(resolveChordMidiNotes("C6/9", { octave: 3 })).toHaveLength(5);
  });

  it("anchors all supported tuning calculations to concert A", () => {
    expect(midiToFrequency(69, 442, "12-tet", "C")).toBeCloseTo(442, 8);
    expect(midiToFrequency(69, 442, "19-tet", "C")).toBeCloseTo(442, 8);
    expect(midiToFrequency(69, 442, "24-tet", "C")).toBeCloseTo(442, 8);
    expect(midiToFrequency(69, 442, "just", "C")).toBeCloseTo(442, 8);
    expect(midiToFrequency(69, 442, "pythagorean", "C")).toBeCloseTo(442, 8);
  });

  it("compiles chords and unmuted tracks in beat time", () => {
    const project = createDefaultProject();
    project.tracks[0].notes = [{ id: "n1", note: "C5", start: 1, duration: 2, velocity: 0.8 }];
    const compiled = compileProjectAudio(project);
    expect(compiled.events.filter((event) => event.source === "chord")).toHaveLength(project.chords.length);
    expect(compiled.events.some((event) => event.sourceId === "n1")).toBe(true);
    expect(compiled.totalBeats).toBe(16);
    expect(getProjectDurationBeats(project)).toBe(16);
  });

  it("expands rhythmic pulse and arpeggio patterns in the shared compiler", () => {
    const project = createDefaultProject();
    project.chords = [{ ...project.chords[0], beats: 2 }];
    project.tracks = [];
    const block = compileProjectAudio(project, DEFAULT_AUDIO_SETTINGS);
    const pulse = compileProjectAudio(project, { ...DEFAULT_AUDIO_SETTINGS, harmonyPattern: "pulse", patternRate: 0.5 });
    const arpeggio = compileProjectAudio(project, { ...DEFAULT_AUDIO_SETTINGS, harmonyPattern: "arpeggio-up", patternRate: 0.5 });

    expect(block.events).toHaveLength(1);
    expect(pulse.events).toHaveLength(4);
    expect(pulse.events.every((event) => event.midiNotes.length > 1)).toBe(true);
    expect(arpeggio.events).toHaveLength(4);
    expect(arpeggio.events.every((event) => event.midiNotes.length === 1)).toBe(true);
  });

  it("preserves microtonal note spelling in compiled track frequencies", () => {
    const project = createDefaultProject();
    project.chords = [];
    project.context.temperament = "19-tet";
    project.tracks = [{
      ...project.tracks[0],
      notes: [
        { id: "sharp", note: "C#4", start: 0, duration: 1, velocity: 0.8 },
        { id: "flat", note: "Db4", start: 1, duration: 1, velocity: 0.8 },
      ],
    }];
    const nineteen = compileProjectAudio(project);
    expect(nineteen.events[0].frequencies[0]).not.toBeCloseTo(nineteen.events[1].frequencies[0], 8);

    project.context.temperament = "24-tet";
    project.tracks[0].notes = [{ id: "quarter", note: "C^4", start: 0, duration: 1, velocity: 0.8 }];
    expect(compileProjectAudio(project).events[0].midiNotes[0]).toBe(60.5);
  });

  it("applies tonal-region tuning from each modulation marker", () => {
    const project = createDefaultProject();
    project.context.temperament = "just";
    project.chords = [
      { ...project.chords[0], id: "first", symbol: "C", beats: 4 },
      { ...project.chords[0], id: "second", symbol: "C", beats: 4 },
    ];
    project.tracks = [];
    project.keyChanges = [{ id: "to-g", beat: 4, tonic: "G", mode: "major" }];
    const events = compileProjectAudio(project).events;
    expect(events[0].frequencies[0]).not.toBeCloseTo(events[1].frequencies[0], 8);
  });
});
