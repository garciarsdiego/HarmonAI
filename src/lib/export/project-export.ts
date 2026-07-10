import { Midi, type Track } from "@tonejs/midi";
import { Note } from "@tonaljs/tonal";

import {
  AUDIO_ENGINE_PPQ,
  compileProjectAudio,
  getProjectDurationBeats,
  resolveChordMidiNotes,
} from "@/lib/audio/engine";
import type { AudioQuality, AudioSettings, InstrumentId, StudioProject, VoiceTrack } from "@/lib/music/types";
import { getNoteTuning, parseTuningNote } from "@/lib/music/tuning";
import { contextAtBeat } from "@/lib/music/regions";

const MIDI_PROGRAMS: Record<InstrumentId, number> = {
  piano: 0,
  "acoustic-guitar": 25,
  "clean-guitar": 27,
  "distorted-guitar": 30,
  pad: 88,
  synth: 80,
  bass: 33,
  voices: 52,
};

const MUSICXML_PROGRAMS: Record<InstrumentId, number> = Object.fromEntries(
  Object.entries(MIDI_PROGRAMS).map(([instrument, program]) => [instrument, program + 1]),
) as Record<InstrumentId, number>;

const DIVISIONS = 480;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const selectAudibleTracks = (project: StudioProject) => {
  const candidates = project.tracks.filter((track) => track.visible && !track.muted);
  const hasSolo = candidates.some((track) => track.solo);
  return hasSolo ? candidates.filter((track) => track.solo) : candidates;
};

const escapeXml = (value: string) => value
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;")
  .replaceAll("'", "&apos;");

const sanitizedFileStem = (name: string) => name
  .normalize("NFKD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-zA-Z0-9-_]+/g, "-")
  .replace(/^-+|-+$/g, "")
  .slice(0, 80) || "harmonai";

export const projectFileStem = (project: Pick<StudioProject, "name">) => sanitizedFileStem(project.name);

export const serializeProjectJson = (project: StudioProject, pretty = true) => {
  const portableProject = { ...project };
  delete portableProject.recordings;
  return JSON.stringify(portableProject, null, pretty ? 2 : 0);
};

const MELODIC_MIDI_CHANNELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15] as const;
const midiChannelForTrack = (index: number) => MELODIC_MIDI_CHANNELS[((index % MELODIC_MIDI_CHANNELS.length) + MELODIC_MIDI_CHANNELS.length) % MELODIC_MIDI_CHANNELS.length];

/**
 * Pitch bend is a channel-wide MIDI message. Expressive exports therefore must
 * never wrap around the 15 melodic channels: doing so changes the tuning of a
 * simultaneous note on the earlier track. The caller gets a clear, actionable
 * error instead of a subtly corrupt MIDI file.
 */
const createExpressiveChannelAllocator = () => {
  let next = 0;
  return () => {
    if (next >= MELODIC_MIDI_CHANNELS.length) {
      throw new Error(
        `MIDI export needs more than ${MELODIC_MIDI_CHANNELS.length} independent pitch-bend channels. Reduce simultaneous microtonal voices or export separate files.`,
      );
    }
    const channel = MELODIC_MIDI_CHANNELS[next];
    next += 1;
    return channel;
  };
};

const configurePitchBendRange = (track: Track) => {
  // Registered Parameter 0,0: pitch bend sensitivity = 2 semitones.
  track.addCC({ number: 101, ticks: 0, value: 0 });
  track.addCC({ number: 100, ticks: 0, value: 0 });
  track.addCC({ number: 6, ticks: 0, value: 2 / 127 });
  track.addCC({ number: 101, ticks: 1, value: 127 / 127 });
  track.addCC({ number: 100, ticks: 1, value: 127 / 127 });
};

const addTunedMidiNote = (track: Track, frequency: number, ticks: number, durationTicks: number, velocity: number) => {
  const targetMidi = 69 + 12 * Math.log2(frequency / 440);
  const baseMidi = clamp(Math.round(targetMidi), 0, 127);
  const bend = clamp((targetMidi - baseMidi) / 2, -1, 1);
  // @tonejs/midi's encoder forwards the raw 14-bit signed value unchanged.
  if (Math.abs(bend) > 0.00001) track.addPitchBend({ ticks, value: Math.round(bend * 8192) });
  track.addNote({ midi: baseMidi, ticks, durationTicks, velocity });
  if (Math.abs(bend) > 0.00001) track.addPitchBend({ ticks: ticks + durationTicks, value: 0 });
};

/** Produces a standard MIDI file without requiring browser globals. */
export const createMidiBytes = (project: StudioProject, audio?: AudioSettings) => {
  const midi = new Midi();
  midi.header.name = project.name;
  midi.header.setTempo(clamp(project.context.tempo, 20, 400));
  midi.header.timeSignatures = [{
    ticks: 0,
    timeSignature: [...project.context.meter],
  }];
  midi.header.keySignatures = [{
    ticks: 0,
    key: project.context.tonic,
    scale: project.context.mode.includes("minor") || project.context.mode === "minor" ? "minor" as const : "major" as const,
  }, ...(project.keyChanges ?? []).map((change) => ({
    ticks: Math.max(0, Math.round(change.beat * midi.header.ppq)),
    key: change.tonic,
    scale: change.mode.includes("minor") || change.mode === "minor" ? "minor" as const : "major" as const,
  }))].sort((left, right) => left.ticks - right.ticks);
  midi.header.update();
  const ppq = midi.header.ppq;

  const expressiveTuning = project.context.temperament !== "12-tet" || Math.abs(project.context.concertPitch - 440) > 0.001;
  const allocateExpressiveChannel = expressiveTuning ? createExpressiveChannelAllocator() : null;
  let harmonyTrackCount = 1;
  if (expressiveTuning) {
    const lanes = new Map<string, Track>();
    const chordEvents = compileProjectAudio(project, audio).events.filter((event) => event.source === "chord");
    for (const event of chordEvents) {
      event.frequencies.forEach((frequency, laneIndex) => {
        const laneKey = `${event.instrument}:${laneIndex}`;
        let lane = lanes.get(laneKey);
        if (!lane) {
          lane = midi.addTrack();
          lane.name = `${event.instrument} harmony ${laneIndex + 1}`;
          lane.channel = allocateExpressiveChannel!();
          lane.instrument.number = MIDI_PROGRAMS[event.instrument];
          configurePitchBendRange(lane);
          lanes.set(laneKey, lane);
        }
        addTunedMidiNote(
          lane,
          frequency,
          Math.max(0, Math.round(event.timeTicks / AUDIO_ENGINE_PPQ * ppq)),
          Math.max(1, Math.round(event.durationTicks / AUDIO_ENGINE_PPQ * ppq)),
          clamp(event.velocity, 0.01, 1),
        );
      });
    }
    harmonyTrackCount = Math.max(1, lanes.size);
  } else if (audio) {
    const tracks = new Map<InstrumentId, Track>();
    for (const event of compileProjectAudio(project, audio).events.filter((item) => item.source === "chord")) {
      let track = tracks.get(event.instrument);
      if (!track) {
        track = midi.addTrack();
        track.name = `${event.instrument} harmony`;
        track.channel = midiChannelForTrack(tracks.size);
        track.instrument.number = MIDI_PROGRAMS[event.instrument];
        tracks.set(event.instrument, track);
      }
      event.midiNotes.forEach((note) => track!.addNote({
        midi: clamp(Math.round(note), 0, 127),
        ticks: Math.max(0, Math.round(event.timeTicks / AUDIO_ENGINE_PPQ * ppq)),
        durationTicks: Math.max(1, Math.round(event.durationTicks / AUDIO_ENGINE_PPQ * ppq)),
        velocity: clamp(event.velocity, 0.01, 1),
      }));
    }
    harmonyTrackCount = Math.max(1, tracks.size);
  } else {
    const harmony = midi.addTrack();
    harmony.name = "Harmony";
    harmony.channel = 0;
    harmony.instrument.number = MIDI_PROGRAMS.piano;
    let beat = 0;
    for (const chord of project.chords) {
      const notes = resolveChordMidiNotes(chord.symbol, {
        octave: 3,
        inversion: chord.inversion,
        voicing: chord.voicing,
        maxNotes: 8,
      });
      for (const note of notes) {
        harmony.addNote({
          midi: clamp(Math.round(note), 0, 127),
          ticks: Math.max(0, Math.round(beat * ppq)),
          durationTicks: Math.max(1, Math.round(Math.max(0.0625, chord.beats) * ppq)),
          velocity: clamp(chord.velocity, 0.01, 1),
        });
      }
      beat += Math.max(0.0625, chord.beats);
    }
  }

  selectAudibleTracks(project).forEach((voiceTrack, index) => {
    if (!expressiveTuning) {
      const track = midi.addTrack();
      track.name = voiceTrack.name;
      track.channel = midiChannelForTrack(harmonyTrackCount + index);
      track.instrument.number = MIDI_PROGRAMS[voiceTrack.instrument];
      for (const timedNote of voiceTrack.notes) {
        if (timedNote.duration <= 0) continue;
        const ticks = Math.max(0, Math.round(timedNote.start * ppq));
        const durationTicks = Math.max(1, Math.round(timedNote.duration * ppq));
        const note = Note.midi(timedNote.note);
        if (note === null) continue;
        track.addNote({ midi: clamp(Math.round(note), 0, 127), ticks, durationTicks, velocity: clamp(timedNote.velocity, 0.01, 1) });
      }
      return;
    }

    // Partition overlapping notes into independent channels. A channel can only
    // carry one pitch bend at a time, while consecutive notes can safely reuse it.
    const lanes: Array<{ track: Track; endTicks: number }> = [];
    const sortedNotes = [...voiceTrack.notes]
      .filter((note) => note.duration > 0)
      .sort((left, right) => left.start - right.start || left.id.localeCompare(right.id));
    for (const timedNote of sortedNotes) {
      const ticks = Math.max(0, Math.round(timedNote.start * ppq));
      const durationTicks = Math.max(1, Math.round(timedNote.duration * ppq));
      let lane = lanes.find((candidate) => candidate.endTicks <= ticks);
      if (!lane) {
        const track = midi.addTrack();
        track.name = lanes.length === 0 ? voiceTrack.name : `${voiceTrack.name} ${lanes.length + 1}`;
        track.channel = allocateExpressiveChannel!();
        track.instrument.number = MIDI_PROGRAMS[voiceTrack.instrument];
        configurePitchBendRange(track);
        lane = { track, endTicks: ticks };
        lanes.push(lane);
      }
      const tuned = getNoteTuning(timedNote.note, contextAtBeat(project, timedNote.start));
      if (tuned) {
        addTunedMidiNote(lane.track, tuned.frequency, ticks, durationTicks, clamp(timedNote.velocity, 0.01, 1));
      } else {
        const note = Note.midi(timedNote.note);
        if (note === null) continue;
        lane.track.addNote({ midi: clamp(Math.round(note), 0, 127), ticks, durationTicks, velocity: clamp(timedNote.velocity, 0.01, 1) });
      }
      lane.endTicks = ticks + durationTicks;
    }
  });

  return midi.toArray();
};

interface XmlPitch {
  step: string;
  alter: number;
  octave: number;
}

const PITCHES_SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const PITCHES_FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

const parsePitchName = (name: string): XmlPitch | null => {
  const parsed = parseTuningNote(name);
  if (!parsed) return null;
  const accidental = parsed.accidentals;
  let alter = 0;
  for (const value of accidental) {
    if (value === "#") alter += 1;
    if (value === "b") alter -= 1;
    if (value === "^") alter += 0.5;
    if (value === "v") alter -= 0.5;
  }
  return {
    step: parsed.letter,
    alter,
    octave: parsed.octave,
  };
};

const pitchFromMidi = (midi: number, preferFlats: boolean): XmlPitch => {
  // MusicXML supports fractional <alter> values. Keeping the fractional MIDI
  // coordinate is essential for 24-TET instead of silently rounding it away.
  const semitone = Math.floor(midi);
  const fractionalAlter = midi - semitone;
  const pitchClass = (preferFlats ? PITCHES_FLAT : PITCHES_SHARP)[((semitone % 12) + 12) % 12];
  const pitch = parsePitchName(`${pitchClass}${Math.floor(semitone / 12) - 1}`)!;
  return { ...pitch, alter: pitch.alter + fractionalAlter };
};

const pitchXml = (pitch: XmlPitch) => [
  "<pitch>",
  `<step>${pitch.step}</step>`,
  pitch.alter === 0 ? "" : `<alter>${pitch.alter}</alter>`,
  `<octave>${pitch.octave}</octave>`,
  "</pitch>",
].join("");

const noteTypeXml = (beats: number) => {
  const values: Array<[number, string, boolean]> = [
    [6, "whole", true],
    [4, "whole", false],
    [3, "half", true],
    [2, "half", false],
    [1.5, "quarter", true],
    [1, "quarter", false],
    [0.75, "eighth", true],
    [0.5, "eighth", false],
    [0.375, "16th", true],
    [0.25, "16th", false],
    [0.125, "32nd", false],
  ];
  const nearest = values.reduce((best, candidate) =>
    Math.abs(candidate[0] - beats) < Math.abs(best[0] - beats) ? candidate : best,
  );
  return `<type>${nearest[1]}</type>${nearest[2] ? "<dot/>" : ""}`;
};

const restXml = (beats: number, voice = 1) => {
  if (beats <= 0) return "";
  return `<note><rest/><duration>${Math.max(1, Math.round(beats * DIVISIONS))}</duration><voice>${voice}</voice>${noteTypeXml(beats)}</note>`;
};

const noteXml = (
  pitch: XmlPitch,
  beats: number,
  options: { chord?: boolean; tieStart?: boolean; tieStop?: boolean; velocity?: number; voice?: number } = {},
) => {
  const ties = `${options.tieStop ? '<tie type="stop"/>' : ""}${options.tieStart ? '<tie type="start"/>' : ""}`;
  const notationTies = `${options.tieStop ? '<tied type="stop"/>' : ""}${options.tieStart ? '<tied type="start"/>' : ""}`;
  return [
    "<note>",
    options.chord ? "<chord/>" : "",
    pitchXml(pitch),
    `<duration>${Math.max(1, Math.round(beats * DIVISIONS))}</duration>`,
    ties,
    `<voice>${options.voice ?? 1}</voice>`,
    noteTypeXml(beats),
    notationTies ? `<notations>${notationTies}</notations>` : "",
    options.velocity === undefined ? "" : `<sound dynamics="${Math.round(clamp(options.velocity, 0, 1) * 100)}"/>`,
    "</note>",
  ].join("");
};

const keyFifths = (tonic: string) => ({
  Cb: -7,
  Gb: -6,
  Db: -5,
  Ab: -4,
  Eb: -3,
  Bb: -2,
  F: -1,
  C: 0,
  G: 1,
  D: 2,
  A: 3,
  E: 4,
  B: 5,
  "F#": 6,
  "C#": 7,
})[tonic] ?? 0;

const musicXmlMode = (mode: StudioProject["context"]["mode"]) => {
  if (mode === "harmonic-minor" || mode === "melodic-minor") return "minor";
  return mode;
};

const relativeMajorShift: Record<StudioProject["context"]["mode"], number> = {
  major: 0,
  dorian: -2,
  phrygian: -4,
  lydian: -5,
  mixolydian: -7,
  minor: -9,
  locrian: -11,
  "harmonic-minor": -9,
  "melodic-minor": -9,
};

const keySignatureTonic = (project: StudioProject) => {
  const tonicMidi = Note.midi(`${project.context.tonic}4`) ?? 60;
  const pitchClass = ((tonicMidi + relativeMajorShift[project.context.mode]) % 12 + 12) % 12;
  const preferFlats = project.context.enharmonic === "flats" || project.context.tonic.includes("b");
  return (preferFlats ? PITCHES_FLAT : PITCHES_SHARP)[pitchClass];
};

const firstMeasureAttributes = (project: StudioProject, clef: "treble" | "bass" = "treble") => [
  "<attributes>",
  `<divisions>${DIVISIONS}</divisions>`,
  `<key><fifths>${keyFifths(keySignatureTonic(project))}</fifths><mode>${musicXmlMode(project.context.mode)}</mode></key>`,
  `<time><beats>${project.context.meter[0]}</beats><beat-type>${project.context.meter[1]}</beat-type></time>`,
  clef === "bass" ? "<clef><sign>F</sign><line>4</line></clef>" : "<clef><sign>G</sign><line>2</line></clef>",
  "</attributes>",
  `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${Math.round(project.context.tempo)}</per-minute></metronome></direction-type><sound tempo="${project.context.tempo}"/></direction>`,
].join("");

interface HarmonyTimelineEvent {
  start: number;
  duration: number;
  symbol: string;
  notes: number[];
  velocity: number;
}

const harmonyKind = (symbol: string) => {
  const lower = symbol.replace(/^[A-Ga-g](?:#{1,2}|b{1,2})?/, "").replace(/\/.+$/, "").toLowerCase();
  if (lower.includes("m7b5") || lower.includes("ø")) return "half-diminished";
  if (lower.includes("dim") || lower.includes("°")) return "diminished";
  if (lower.includes("aug") || lower.includes("+")) return "augmented";
  if (lower.includes("maj13")) return "major-13th";
  if (/^m13/.test(lower)) return "minor-13th";
  if (lower.includes("13")) return "dominant-13th";
  if (lower.includes("maj9")) return "major-ninth";
  if (/^m9/.test(lower)) return "minor-ninth";
  if (lower.includes("9")) return "dominant-ninth";
  if (lower.includes("maj7")) return "major-seventh";
  if (/^m(?:7|11)/.test(lower) && !lower.includes("maj")) return "minor-seventh";
  if (lower.includes("sus2")) return "suspended-second";
  if (lower.includes("sus")) return "suspended-fourth";
  if (/^m(?!aj)/.test(lower)) return "minor";
  if (lower.includes("7")) return "dominant";
  return "major";
};

const harmonyXml = (symbol: string) => {
  const slash = symbol.match(/\/([A-Ga-g](?:#|b)?)$/);
  const rootMatch = symbol.match(/^([A-Ga-g])([#b]?)/);
  if (!rootMatch) return "";
  const alteration = rootMatch[2] === "#" ? 1 : rootMatch[2] === "b" ? -1 : 0;
  const bass = slash ? parsePitchName(`${slash[1]}4`) : null;
  return [
    "<harmony>",
    `<root><root-step>${rootMatch[1].toUpperCase()}</root-step>${alteration ? `<root-alter>${alteration}</root-alter>` : ""}</root>`,
    `<kind text="${escapeXml(symbol)}">${harmonyKind(symbol)}</kind>`,
    bass ? `<bass><bass-step>${bass.step}</bass-step>${bass.alter ? `<bass-alter>${bass.alter}</bass-alter>` : ""}</bass>` : "",
    "</harmony>",
  ].join("");
};

const renderHarmonyPart = (project: StudioProject, measureCount: number, measureBeats: number) => {
  let cursor = 0;
  const timeline: HarmonyTimelineEvent[] = project.chords.map((chord) => {
    const event = {
      start: cursor,
      duration: Math.max(0.0625, chord.beats),
      symbol: chord.symbol,
      notes: resolveChordMidiNotes(chord.symbol, {
        octave: 3,
        inversion: chord.inversion,
        voicing: chord.voicing,
      }),
      velocity: chord.velocity,
    };
    cursor += event.duration;
    return event;
  });
  const preferFlats = project.context.enharmonic === "flats" || project.context.tonic.includes("b");

  const measures: string[] = [];
  for (let measureIndex = 0; measureIndex < measureCount; measureIndex += 1) {
    const measureStart = measureIndex * measureBeats;
    const measureEnd = measureStart + measureBeats;
    let measureCursor = measureStart;
    const contents: string[] = [];
    if (measureIndex === 0) contents.push(firstMeasureAttributes(project));
    for (const change of (project.keyChanges ?? []).filter((item) => item.beat >= measureStart && item.beat < measureEnd)) {
      const offset = Math.max(0, Math.round((change.beat - measureStart) * DIVISIONS));
      contents.push(`<direction placement="above"><direction-type><words>${escapeXml(`${change.tonic} ${change.mode}`)}</words></direction-type>${offset ? `<offset>${offset}</offset>` : ""}</direction>`);
    }
    for (const event of timeline) {
      const eventEnd = event.start + event.duration;
      const segmentStart = Math.max(event.start, measureStart);
      const segmentEnd = Math.min(eventEnd, measureEnd);
      if (segmentEnd <= segmentStart) continue;
      if (segmentStart > measureCursor) contents.push(restXml(segmentStart - measureCursor));
      contents.push(harmonyXml(event.symbol));
      const beats = segmentEnd - segmentStart;
      event.notes.forEach((midi, noteIndex) => {
        contents.push(noteXml(pitchFromMidi(midi, preferFlats), beats, {
          chord: noteIndex > 0,
          tieStop: event.start < segmentStart,
          tieStart: eventEnd > segmentEnd,
          velocity: event.velocity,
        }));
      });
      if (event.notes.length === 0) contents.push(restXml(beats));
      measureCursor = Math.max(measureCursor, segmentEnd);
    }
    if (measureCursor < measureEnd) contents.push(restXml(measureEnd - measureCursor));
    measures.push(`<measure number="${measureIndex + 1}">${contents.join("")}</measure>`);
  }
  return `<part id="P1">${measures.join("")}</part>`;
};

interface VoiceSegment {
  start: number;
  end: number;
  pitch: XmlPitch;
  velocity: number;
  tieStart: boolean;
  tieStop: boolean;
}

const voiceSegmentsForMeasure = (track: VoiceTrack, measureStart: number, measureEnd: number) => {
  const segments: VoiceSegment[] = [];
  for (const note of track.notes) {
    const pitch = parsePitchName(note.note);
    if (!pitch || note.duration <= 0) continue;
    const noteEnd = note.start + note.duration;
    const start = Math.max(note.start, measureStart);
    const end = Math.min(noteEnd, measureEnd);
    if (end <= start) continue;
    segments.push({
      start,
      end,
      pitch,
      velocity: note.velocity,
      tieStop: note.start < start,
      tieStart: noteEnd > end,
    });
  }
  return segments.sort((left, right) => left.start - right.start || left.pitch.step.localeCompare(right.pitch.step));
};

/**
 * MusicXML advances one cursor per <voice>. Previously, a note that began
 * before the preceding note ended was dropped. Interval partitioning preserves
 * every independent line and lets us rewind with <backup> between voices.
 */
const partitionVoiceSegments = (segments: VoiceSegment[]) => {
  const lanes: VoiceSegment[][] = [];
  const laneEnds: number[] = [];
  for (const segment of segments) {
    const laneIndex = laneEnds.findIndex((end) => end <= segment.start);
    if (laneIndex === -1) {
      lanes.push([segment]);
      laneEnds.push(segment.end);
    } else {
      lanes[laneIndex].push(segment);
      laneEnds[laneIndex] = segment.end;
    }
  }
  return lanes;
};

const renderVoicePart = (
  project: StudioProject,
  track: VoiceTrack,
  partIndex: number,
  measureCount: number,
  measureBeats: number,
) => {
  const measures: string[] = [];
  for (let measureIndex = 0; measureIndex < measureCount; measureIndex += 1) {
    const measureStart = measureIndex * measureBeats;
    const measureEnd = measureStart + measureBeats;
    const segments = voiceSegmentsForMeasure(track, measureStart, measureEnd);
    const contents: string[] = [];
    if (measureIndex === 0) contents.push(firstMeasureAttributes(project, track.role === "bass" ? "bass" : "treble"));
    const lanes = partitionVoiceSegments(segments);
    // A silent measure still needs a rhythm-bearing voice.
    if (lanes.length === 0) lanes.push([]);
    lanes.forEach((lane, laneIndex) => {
      if (laneIndex > 0) contents.push(`<backup><duration>${Math.round(measureBeats * DIVISIONS)}</duration></backup>`);
      const voice = laneIndex + 1;
      let cursor = measureStart;
      for (const segment of lane) {
        if (segment.start > cursor) contents.push(restXml(segment.start - cursor, voice));
        contents.push(noteXml(segment.pitch, segment.end - segment.start, {
          tieStart: segment.tieStart,
          tieStop: segment.tieStop,
          velocity: segment.velocity,
          voice,
        }));
        cursor = segment.end;
      }
      if (cursor < measureEnd) contents.push(restXml(measureEnd - cursor, voice));
    });
    measures.push(`<measure number="${measureIndex + 1}">${contents.join("")}</measure>`);
  }
  return `<part id="P${partIndex}">${measures.join("")}</part>`;
};

/** Serializes harmony and every voice track as a MusicXML 4.0 part. */
export const serializeMusicXml = (project: StudioProject) => {
  const measureBeats = project.context.meter[0] * (4 / project.context.meter[1]);
  const totalBeats = Math.max(measureBeats, getProjectDurationBeats(project));
  const measureCount = Math.max(1, Math.ceil(totalBeats / measureBeats));
  const tracks = selectAudibleTracks(project);
  const partList = [
    '<score-part id="P1"><part-name>Harmony</part-name><score-instrument id="P1-I1"><instrument-name>Piano</instrument-name></score-instrument><midi-instrument id="P1-I1"><midi-channel>1</midi-channel><midi-program>1</midi-program></midi-instrument></score-part>',
    ...tracks.map((track, index) => {
      const part = index + 2;
      return `<score-part id="P${part}"><part-name>${escapeXml(track.name)}</part-name><score-instrument id="P${part}-I1"><instrument-name>${escapeXml(track.instrument)}</instrument-name></score-instrument><midi-instrument id="P${part}-I1"><midi-channel>${Math.min(16, part)}</midi-channel><midi-program>${MUSICXML_PROGRAMS[track.instrument]}</midi-program></midi-instrument></score-part>`;
    }),
  ].join("");
  const parts = [
    renderHarmonyPart(project, measureCount, measureBeats),
    ...tracks.map((track, index) => renderVoicePart(project, track, index + 2, measureCount, measureBeats)),
  ].join("");
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="no"?>',
    '<score-partwise version="4.0">',
    `<work><work-title>${escapeXml(project.name)}</work-title></work>`,
    '<identification><encoding><software>HarmonAI</software></encoding></identification>',
    `<part-list>${partList}</part-list>`,
    parts,
    "</score-partwise>",
  ].join("");
};

export interface WavExportOptions {
  sampleRate?: number;
  masterGain?: number;
  chordGain?: number;
  tailSeconds?: number;
  maxDurationSeconds?: number;
  normalize?: boolean;
  download?: boolean;
  fileName?: string;
  audio?: AudioSettings;
  quality?: AudioQuality;
  /** Render outside the UI thread when Web Workers are available. */
  useWorker?: boolean;
  /** Defensive limit for pathological projects. */
  maxEvents?: number;
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
}

interface SynthEvent {
  frequency: number;
  startSeconds: number;
  durationSeconds: number;
  gain: number;
  pan: number;
  instrument: InstrumentId;
  quality: AudioQuality;
}

const harmonicsForInstrument = (instrument: InstrumentId, quality: AudioQuality) => {
  const studio = quality === "studio";
  if (instrument === "bass") return studio ? [1, 0.46, 0.2, 0.08] : [1, 0.28, 0.1];
  if (instrument === "distorted-guitar") return studio ? [1, 0.78, 0.48, 0.3, 0.16, 0.08] : [1, 0.56, 0.28, 0.12];
  if (instrument.includes("guitar")) return studio ? [1, 0.54, 0.26, 0.12, 0.05] : [1, 0.36, 0.12];
  if (instrument === "voices") return studio ? [1, 0.26, 0.14, 0.08, 0.04] : [1, 0.16, 0.06];
  if (instrument === "pad") return studio ? [1, 0.32, 0.18, 0.09] : [1, 0.18, 0.08];
  if (instrument === "synth") return studio ? [1, 0.58, 0.38, 0.24, 0.12] : [1, 0.4, 0.2];
  return studio ? [1, 0.44, 0.2, 0.1, 0.04] : [1, 0.28, 0.1];
};

const envelopeAt = (position: number, duration: number, instrument: InstrumentId) => {
  const attackSeconds = instrument === "pad" ? 0.35 : instrument === "voices" ? 0.14 : 0.008;
  const releaseSeconds = instrument === "pad" ? 0.7 : instrument === "voices" ? 0.45 : 0.16;
  const attack = Math.min(1, position / Math.max(0.001, Math.min(attackSeconds, duration * 0.35)));
  const remaining = duration - position;
  const release = Math.min(1, remaining / Math.max(0.001, Math.min(releaseSeconds, duration * 0.45)));
  const decay = instrument.includes("guitar") || instrument === "piano"
    ? Math.exp(-position / Math.max(0.18, duration * 0.72))
    : 1;
  return Math.max(0, Math.min(attack, release)) * decay;
};

const addSynthEvent = (
  left: Float32Array,
  right: Float32Array,
  event: SynthEvent,
  sampleRate: number,
) => {
  const startSample = Math.max(0, Math.floor(event.startSeconds * sampleRate));
  const durationSamples = Math.max(1, Math.floor(event.durationSeconds * sampleRate));
  const endSample = Math.min(left.length, startSample + durationSamples);
  const pan = clamp(event.pan, -1, 1);
  const leftGain = Math.cos(((pan + 1) * Math.PI) / 4);
  const rightGain = Math.sin(((pan + 1) * Math.PI) / 4);
  const harmonics = harmonicsForInstrument(event.instrument, event.quality);
  const harmonicScale = 1 / harmonics.reduce((sum, value) => sum + Math.abs(value), 0);
  for (let sampleIndex = startSample; sampleIndex < endSample; sampleIndex += 1) {
    const position = (sampleIndex - startSample) / sampleRate;
    const envelope = envelopeAt(position, event.durationSeconds, event.instrument);
    let sample = 0;
    for (let harmonic = 0; harmonic < harmonics.length; harmonic += 1) {
      if (event.frequency * (harmonic + 1) >= sampleRate * 0.45) continue;
      sample += harmonics[harmonic] * Math.sin(2 * Math.PI * event.frequency * (harmonic + 1) * position);
    }
    sample *= event.gain * envelope * harmonicScale;
    left[sampleIndex] += sample * leftGain;
    right[sampleIndex] += sample * rightGain;
  }
};

export const encodePcm16Wav = (channels: readonly Float32Array[], sampleRate: number) => {
  if (channels.length === 0 || channels.some((channel) => channel.length !== channels[0].length)) {
    throw new Error("WAV channels must be non-empty and have equal lengths.");
  }
  const channelCount = channels.length;
  const frameCount = channels[0].length;
  const bytesPerSample = 2;
  const dataLength = frameCount * channelCount * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);
  const writeText = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) view.setUint8(offset + index, text.charCodeAt(index));
  };
  writeText(0, "RIFF");
  view.setUint32(4, 36 + dataLength, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channelCount, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channelCount * bytesPerSample, true);
  view.setUint16(32, channelCount * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, dataLength, true);
  let offset = 44;
  for (let frame = 0; frame < frameCount; frame += 1) {
    for (const channel of channels) {
      const sample = clamp(channel[frame], -1, 1);
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += bytesPerSample;
    }
  }
  return new Uint8Array(buffer);
};

export interface AudioBufferLike {
  sampleRate: number;
  numberOfChannels: number;
  length: number;
  getChannelData: (channel: number) => Float32Array;
}

export const encodeAudioBufferToWav = (buffer: AudioBufferLike) => {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel));
  return encodePcm16Wav(channels, buffer.sampleRate);
};

interface PreparedWavRender {
  sampleRate: number;
  frameCount: number;
  events: SynthEvent[];
  masterGain: number;
  normalize: boolean;
}

const prepareProjectWavRender = (project: StudioProject, options: WavExportOptions = {}): PreparedWavRender => {
  const sampleRate = Math.round(clamp(options.sampleRate ?? 44_100, 8_000, 96_000));
  const tempo = clamp(project.context.tempo, 20, 400);
  const secondsPerBeat = 60 / tempo;
  const tailSeconds = clamp(options.tailSeconds ?? 0.4, 0, 10);
  const durationSeconds = getProjectDurationBeats(project) * secondsPerBeat + tailSeconds;
  const maxDuration = options.maxDurationSeconds ?? 600;
  if (durationSeconds > maxDuration) {
    throw new Error(`WAV export is ${durationSeconds.toFixed(1)} seconds; the configured limit is ${maxDuration} seconds.`);
  }
  const frameCount = Math.max(1, Math.ceil(Math.max(0.1, durationSeconds) * sampleRate));
  const events: SynthEvent[] = [];
  const audio = options.audio;
  const quality = options.quality ?? audio?.quality ?? "standard";
  const swungBeat = (beat: number) => {
    const swing = clamp(project.context.swing, 0, 1);
    const eighth = Math.round(beat * 2);
    return eighth % 2 === 1 && Math.abs(beat * 2 - eighth) < 0.001 ? beat + swing / 6 : beat;
  };
  const compiled = compileProjectAudio(project, audio);
  for (const compiledEvent of compiled.events) {
    const trackId = compiledEvent.runtimeKey.startsWith("track:")
      ? compiledEvent.runtimeKey.slice("track:".length)
      : null;
    const track = trackId ? project.tracks.find((item) => item.id === trackId) : null;
    const channel = compiledEvent.source === "chord" ? audio?.channels[compiledEvent.instrument] : null;
    const volume = track?.volume ?? channel?.volume ?? 0.75;
    const pan = track?.pan ?? channel?.pan ?? 0;
    const baseGain = compiledEvent.source === "chord" ? options.chordGain ?? 0.16 : 0.2;
    for (const frequency of compiledEvent.frequencies) {
      events.push({
        frequency,
        startSeconds: Math.max(0, swungBeat(compiledEvent.timeTicks / AUDIO_ENGINE_PPQ) * secondsPerBeat),
        durationSeconds: Math.max(0.04, compiledEvent.durationTicks / AUDIO_ENGINE_PPQ * secondsPerBeat),
        gain: baseGain * clamp(compiledEvent.velocity * volume, 0, 1),
        pan,
        instrument: compiledEvent.instrument,
        quality,
      });
    }
  }
  const maxEvents = Math.max(1, Math.floor(options.maxEvents ?? 100_000));
  if (events.length > maxEvents) {
    throw new Error(`WAV export contains ${events.length.toLocaleString()} synth events; the configured limit is ${maxEvents.toLocaleString()}.`);
  }

  return {
    sampleRate,
    frameCount,
    events,
    masterGain: clamp(options.masterGain ?? audio?.masterVolume ?? 0.9, 0, 2),
    normalize: options.normalize ?? true,
  };
};

const synthesizePreparedWav = ({ sampleRate, frameCount, events, masterGain, normalize }: PreparedWavRender) => {
  const left = new Float32Array(frameCount);
  const right = new Float32Array(frameCount);
  for (const event of events) addSynthEvent(left, right, event, sampleRate);

  let peak = 0;
  for (let index = 0; index < frameCount; index += 1) {
    left[index] *= masterGain;
    right[index] *= masterGain;
    peak = Math.max(peak, Math.abs(left[index]), Math.abs(right[index]));
  }
  if (normalize && peak > 0.96) {
    const scale = 0.96 / peak;
    for (let index = 0; index < frameCount; index += 1) {
      left[index] *= scale;
      right[index] *= scale;
    }
  }
  return encodePcm16Wav([left, right], sampleRate);
};

/**
 * Lightweight deterministic WAV renderer. This synchronous form is retained
 * for tests and server-side callers; browser downloads use the worker-backed
 * variant below to keep transport and editing responsive.
 */
export const renderProjectWav = (project: StudioProject, options: WavExportOptions = {}) =>
  synthesizePreparedWav(prepareProjectWavRender(project, options));

/** Renders WAV data in a dedicated worker with a deterministic local fallback. */
export const renderProjectWavAsync = async (project: StudioProject, options: WavExportOptions = {}) => {
  const prepared = prepareProjectWavRender(project, options);
  if (options.signal?.aborted) throw new DOMException("WAV export was cancelled.", "AbortError");
  if (options.useWorker === false || typeof Worker === "undefined" || typeof window === "undefined") {
    options.onProgress?.(0);
    const data = synthesizePreparedWav(prepared);
    options.onProgress?.(1);
    return data;
  }

  return new Promise<Uint8Array>((resolve, reject) => {
    const worker = new Worker("/wav-render-worker.js", { name: "harmonai-wav" });
    const timeout = window.setTimeout(() => {
      worker.terminate();
      reject(new Error("WAV rendering timed out. Shorten the project or lower the sample rate."));
    }, 600_000);

    const cleanup = () => {
      window.clearTimeout(timeout);
      options.signal?.removeEventListener("abort", abort);
      worker.terminate();
    };
    const abort = () => {
      cleanup();
      reject(new DOMException("WAV export was cancelled.", "AbortError"));
    };
    options.signal?.addEventListener("abort", abort, { once: true });
    worker.onerror = (event) => {
      cleanup();
      reject(new Error(event.message || "The WAV render worker failed."));
    };
    worker.onmessage = (event: MessageEvent<{ type: string; progress?: number; buffer?: ArrayBuffer; error?: string }>) => {
      const message = event.data;
      if (message.type === "progress") {
        options.onProgress?.(clamp(message.progress ?? 0, 0, 1));
        return;
      }
      if (message.type === "error") {
        cleanup();
        reject(new Error(message.error || "The WAV render worker failed."));
        return;
      }
      if (message.type === "complete" && message.buffer) {
        cleanup();
        options.onProgress?.(1);
        resolve(new Uint8Array(message.buffer));
      }
    };
    options.onProgress?.(0);
    worker.postMessage({ type: "render", payload: prepared });
  });
};

export interface ImageExportOptions {
  backgroundColor?: string;
  pixelRatio?: number;
  width?: number;
  height?: number;
  cacheBust?: boolean;
  download?: boolean;
  fileName?: string;
}

const requireBrowserElement = (element: HTMLElement) => {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new Error("Image and PDF exports require a browser DOM.");
  }
  if (!element || typeof element.getBoundingClientRect !== "function") {
    throw new Error("A valid HTML element is required for image export.");
  }
};

export const exportElementPng = async (element: HTMLElement, optionsOrName: ImageExportOptions | string = {}) => {
  requireBrowserElement(element);
  const options = typeof optionsOrName === "string" ? { fileName: optionsOrName } : optionsOrName;
  const { toBlob } = await import("html-to-image");
  const blob = await toBlob(element, {
    backgroundColor: options.backgroundColor ?? "#ffffff",
    pixelRatio: clamp(options.pixelRatio ?? 2, 1, 4),
    width: options.width,
    height: options.height,
    cacheBust: options.cacheBust ?? true,
  });
  if (!blob) throw new Error("The browser could not render this element as PNG.");
  if (options.download ?? true) {
    downloadExport(blob, `${sanitizedFileStem(options.fileName ?? "harmonai")}.png`, "image/png");
  }
  return blob;
};

export interface PdfExportOptions extends ImageExportOptions {
  orientation?: "portrait" | "landscape";
  marginPoints?: number;
  title?: string;
}

export const exportElementPdf = async (element: HTMLElement, optionsOrName: PdfExportOptions | string = {}) => {
  requireBrowserElement(element);
  const options = typeof optionsOrName === "string"
    ? { fileName: optionsOrName, title: optionsOrName }
    : optionsOrName;
  const [{ toPng }, { jsPDF }] = await Promise.all([import("html-to-image"), import("jspdf")]);
  const bounds = element.getBoundingClientRect();
  const orientation = options.orientation ?? (bounds.width > bounds.height ? "landscape" : "portrait");
  const image = await toPng(element, {
    backgroundColor: options.backgroundColor ?? "#ffffff",
    pixelRatio: clamp(options.pixelRatio ?? 2, 1, 4),
    width: options.width,
    height: options.height,
    cacheBust: options.cacheBust ?? true,
  });
  const documentPdf = new jsPDF({ orientation, unit: "pt", format: "a4", compress: true });
  if (options.title) documentPdf.setProperties({ title: options.title });
  const margin = clamp(options.marginPoints ?? 28, 0, 100);
  const pageWidth = documentPdf.internal.pageSize.getWidth();
  const pageHeight = documentPdf.internal.pageSize.getHeight();
  const innerWidth = pageWidth - margin * 2;
  const innerHeight = pageHeight - margin * 2;
  const imageWidth = Math.max(1, options.width ?? bounds.width);
  const imageHeight = Math.max(1, options.height ?? bounds.height);
  const renderedHeight = imageHeight * (innerWidth / imageWidth);
  const pageCount = Math.max(1, Math.ceil(renderedHeight / innerHeight));
  for (let page = 0; page < pageCount; page += 1) {
    if (page > 0) documentPdf.addPage("a4", orientation);
    documentPdf.addImage(image, "PNG", margin, margin - page * innerHeight, innerWidth, renderedHeight, undefined, "FAST");
  }
  const blob = documentPdf.output("blob");
  if (options.download ?? true) {
    downloadExport(blob, `${sanitizedFileStem(options.fileName ?? options.title ?? "harmonai")}.pdf`, "application/pdf");
  }
  return blob;
};

export interface ChordSheetPdfOptions {
  download?: boolean;
  fileName?: string;
}

/** Creates a semantic, print-oriented chord sheet without capturing application chrome. */
export const exportProjectChordSheetPdf = async (
  project: StudioProject,
  options: ChordSheetPdfOptions = {},
) => {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4", compress: true });
  pdf.setProperties({ title: project.name, subject: "HarmonAI chord sheet" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 42;
  const contentWidth = pageWidth - margin * 2;
  let y = 56;

  const ensureSpace = (height: number) => {
    if (y + height <= pageHeight - margin) return;
    pdf.addPage();
    y = margin;
  };

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(22);
  pdf.text(project.name || "Untitled harmony", margin, y);
  y += 24;
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(10);
  pdf.setTextColor(82, 82, 78);
  pdf.text(
    `${project.context.tonic} ${project.context.mode.replaceAll("-", " ")}  ·  ${project.context.meter[0]}/${project.context.meter[1]}  ·  ${Math.round(project.context.tempo)} BPM  ·  ${project.context.style}`,
    margin,
    y,
  );
  y += 15;
  if (project.keyChanges?.length) {
    const regions = [...project.keyChanges]
      .sort((left, right) => left.beat - right.beat)
      .map((change) => `${change.tonic} ${change.mode.replaceAll("-", " ")} @ ${change.beat}`)
      .join("  |  ");
    const regionLines = pdf.splitTextToSize(`Key changes: ${regions}`, contentWidth) as string[];
    pdf.text(regionLines, margin, y);
    y += regionLines.length * 11 + 13;
  } else {
    y += 13;
  }
  pdf.setTextColor(24, 24, 22);

  const columns = 4;
  const gap = 8;
  const cellWidth = (contentWidth - gap * (columns - 1)) / columns;
  const cellHeight = 62;
  project.chords.forEach((chord, index) => {
    if (index % columns === 0) ensureSpace(cellHeight + 12);
    const column = index % columns;
    const x = margin + column * (cellWidth + gap);
    pdf.setDrawColor(214, 212, 205);
    pdf.setFillColor(249, 248, 245);
    pdf.roundedRect(x, y, cellWidth, cellHeight, 4, 4, "FD");
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(15);
    pdf.text(chord.symbol, x + 10, y + 24, { maxWidth: cellWidth - 20 });
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    pdf.setTextColor(105, 104, 99);
    const beatLabel = Number.isInteger(chord.beats)
      ? String(chord.beats)
      : chord.beats.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
    pdf.text(`${beatLabel} beats`, x + 10, y + 44);
    pdf.setTextColor(24, 24, 22);
    if (column === columns - 1 || index === project.chords.length - 1) y += cellHeight + 10;
  });

  if (project.chords.length === 0) {
    pdf.setFont("helvetica", "italic");
    pdf.setFontSize(11);
    pdf.text("No chords in this project.", margin, y);
    y += 24;
  }

  const tracks = selectAudibleTracks(project);
  if (tracks.length > 0) {
    ensureSpace(54 + tracks.length * 15);
    y += 10;
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(12);
    pdf.text("Audible tracks", margin, y);
    y += 18;
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    for (const track of tracks) {
      pdf.text(`${track.name} · ${track.instrument} · ${track.notes.length} notes`, margin, y);
      y += 14;
    }
  }

  pdf.setFontSize(8);
  pdf.setTextColor(120, 119, 114);
  pdf.text("Created with HarmonAI", margin, pageHeight - 24);
  const blob = pdf.output("blob");
  if (options.download === true) {
    downloadExport(blob, `${sanitizedFileStem(options.fileName ?? project.name)}.pdf`, "application/pdf");
  }
  return blob;
};

export const downloadExport = (
  content: string | Uint8Array | Blob,
  filename: string,
  mimeType = "application/octet-stream",
) => {
  if (typeof document === "undefined" || typeof URL === "undefined") {
    throw new Error("Downloads require a browser DOM.");
  }
  const blob = content instanceof Blob ? content : new Blob([content as BlobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
};

export const downloadProjectJson = (project: StudioProject) =>
  downloadExport(serializeProjectJson(project), `${projectFileStem(project)}.json`, "application/json;charset=utf-8");

export const downloadMidi = (project: StudioProject, audio?: AudioSettings) =>
  downloadExport(createMidiBytes(project, audio), `${projectFileStem(project)}.mid`, "audio/midi");

export const downloadMusicXml = (project: StudioProject) =>
  downloadExport(serializeMusicXml(project), `${projectFileStem(project)}.musicxml`, "application/vnd.recordare.musicxml+xml");

export const downloadWav = async (project: StudioProject, options?: WavExportOptions) =>
  downloadExport(await renderProjectWavAsync(project, options), `${projectFileStem(project)}.wav`, "audio/wav");

export interface ExportBehavior {
  download?: boolean;
  fileName?: string;
}

export const exportProjectJson = (project: StudioProject, behavior: ExportBehavior = {}) => {
  const data = serializeProjectJson(project);
  if (behavior.download ?? true) {
    downloadExport(data, `${sanitizedFileStem(behavior.fileName ?? project.name)}.json`, "application/json;charset=utf-8");
  }
  return data;
};

export const exportMidi = (project: StudioProject, behavior: ExportBehavior = {}) => {
  const data = createMidiBytes(project);
  if (behavior.download ?? true) {
    downloadExport(data, `${sanitizedFileStem(behavior.fileName ?? project.name)}.mid`, "audio/midi");
  }
  return data;
};

export const exportMusicXml = (project: StudioProject, behavior: ExportBehavior = {}) => {
  const data = serializeMusicXml(project);
  if (behavior.download ?? true) {
    downloadExport(data, `${sanitizedFileStem(behavior.fileName ?? project.name)}.musicxml`, "application/vnd.recordare.musicxml+xml");
  }
  return data;
};

const isAudioSettings = (value: WavExportOptions | AudioSettings): value is AudioSettings =>
  "channels" in value && "masterVolume" in value;

export const exportWav = (
  project: StudioProject,
  optionsOrAudio: WavExportOptions | AudioSettings = {},
) => {
  const audio = isAudioSettings(optionsOrAudio) ? optionsOrAudio : null;
  const options: WavExportOptions = audio
    ? { masterGain: audio.masterVolume, audio, quality: audio.quality, download: true }
    : optionsOrAudio as WavExportOptions;
  const data = renderProjectWav(project, options);
  if (options.download ?? true) {
    downloadExport(data, `${sanitizedFileStem(options.fileName ?? project.name)}.wav`, "audio/wav");
  }
  return data;
};
