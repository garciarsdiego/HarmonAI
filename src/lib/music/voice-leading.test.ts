import { describe, expect, it } from "vitest";
import { createDefaultProject } from "./catalog";
import {
  generateVoiceLeading,
  generateVoiceTracks,
  midiToNote,
  noteToMidi,
} from "./voice-leading";

describe("pitch conversion", () => {
  it("round-trips standard MIDI notes and understands accidentals", () => {
    expect(noteToMidi("C4")).toBe(60);
    expect(noteToMidi("Bb3")).toBe(58);
    expect(noteToMidi("E#4")).toBe(65);
    expect(midiToNote(61, "flats")).toBe("Db4");
    expect(midiToNote(66, "sharps")).toBe("F#4");
  });
});

describe("minimum-motion voice generation", () => {
  it("holds every voice on a repeated chord", () => {
    const result = generateVoiceLeading(["Cmaj7", "Cmaj7"], { voiceCount: 4 });
    expect(result.voices).toHaveLength(4);
    expect(result.totalMotion).toBe(0);
    expect(result.motionScore).toBe(1);
    expect(result.strategy).toBe("dynamic-programming");
    expect(result.midiVoicings[1]).toEqual(result.midiVoicings[0]);
  });

  it("keeps voices ordered, in range, and on chord tones", () => {
    const ranges = [
      { min: "C3", max: "C4" },
      { min: "E3", max: "C5" },
      { min: "G3", max: "E5" },
      { min: "C4", max: "G5" },
    ];
    const result = generateVoiceLeading(["Cmaj7", "G/B", "Am7", "Fmaj7"], {
      voiceCount: 4,
      ranges,
      contextTonic: "C",
    });
    expect(result.voicings).toHaveLength(4);
    for (const voicing of result.midiVoicings) {
      expect(voicing).toHaveLength(4);
      expect([...voicing].sort((a, b) => a - b)).toEqual(voicing);
    }
    result.voices.forEach((voice, index) => {
      const min = noteToMidi(ranges[index].min) ?? 0;
      const max = noteToMidi(ranges[index].max) ?? 127;
      expect(voice.notes.every((note) => note.midi >= min && note.midi <= max)).toBe(true);
    });
  });

  it("materializes generated notes into the project's voice tracks", () => {
    const project = createDefaultProject();
    const generated = generateVoiceTracks(project);
    const originalMelody = project.tracks.find((track) => track.role === "melody");
    const generatedMelody = generated.find((track) => track.role === "melody");
    expect(generatedMelody?.notes).toEqual(originalMelody?.notes);
    for (const track of generated.filter((candidate) => candidate.role === "voice")) {
      expect(track.notes).toHaveLength(project.chords.length);
      expect(track.notes.map((note) => note.start)).toEqual([0, 4, 8, 12]);
    }
  });

  it("uses a bounded large-ensemble strategy above eight voices", () => {
    const result = generateVoiceLeading(["Cmaj7", "G7", "Cmaj7"], { voiceCount: 12 });
    expect(result.strategy).toBe("greedy-large-ensemble");
    expect(result.voices).toHaveLength(12);
    expect(result.midiVoicings.every((voicing) => voicing.length === 12)).toBe(true);
    expect(result.motionScore).toBeGreaterThanOrEqual(0);
    expect(result.motionScore).toBeLessThanOrEqual(1);
    expect(result.violations).toEqual(expect.any(Array));
  });

  it("does not throw when a project contains more than eight eligible voice tracks", () => {
    const project = createDefaultProject();
    const voiceTemplate = project.tracks.find((track) => track.role === "voice");
    expect(voiceTemplate).toBeDefined();
    project.tracks = [
      ...project.tracks.filter((track) => track.role !== "voice"),
      ...Array.from({ length: 12 }, (_, index) => ({
        ...voiceTemplate!,
        id: `voice_${index}`,
        name: `Voice ${index + 1}`,
        notes: [],
        range: { min: "C3", max: "C6" },
      })),
    ];
    const generated = generateVoiceTracks(project);
    const voiceTracks = generated.filter((track) => track.role === "voice");
    expect(voiceTracks).toHaveLength(12);
    expect(voiceTracks.every((track) => track.notes.length === project.chords.length)).toBe(true);
  });
});
