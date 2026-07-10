import { Chord, Note } from "@tonaljs/tonal";
import { isCompoundMeter, quarterNotesPerMeterBeat } from "@/lib/music/meter";
import { contextAtBeat } from "@/lib/music/regions";
import { getNoteTuning } from "@/lib/music/tuning";

import type {
  AudioSettings,
  AudioQuality,
  ChordEvent,
  InstrumentId,
  StudioProject,
  TemperamentId,
} from "@/lib/music/types";

const ENGINE_PPQ = 960;
export const AUDIO_ENGINE_PPQ = ENGINE_PPQ;
const MIN_GAIN = 0.0001;
const INSTRUMENTS: InstrumentId[] = [
  "piano",
  "acoustic-guitar",
  "clean-guitar",
  "distorted-guitar",
  "pad",
  "synth",
  "bass",
  "voices",
];

type ToneModule = typeof import("tone");
type ToneVolume = InstanceType<ToneModule["Volume"]>;
type ToneLimiter = InstanceType<ToneModule["Limiter"]>;
type ToneChannel = InstanceType<ToneModule["Channel"]>;

interface DisposableToneObject {
  dispose: () => unknown;
}

interface RuntimePatch {
  readonly instrument: InstrumentId;
  readonly channel: ToneChannel;
  trigger: (notes: number[], duration: string | number, time: number, velocity: number) => void;
  attack: (notes: number[], time: number, velocity: number) => void;
  release: (notes: number[], time: number) => void;
  releaseAll: (time?: number) => void;
  setMix: (volume: number, pan: number, muted: boolean, solo: boolean) => void;
  dispose: () => void;
}

interface RuntimePart {
  dispose: () => unknown;
}

interface ScheduledToneEvent {
  time: string;
  duration: string;
  notes: number[];
  velocity: number;
  instrument: InstrumentId;
  runtimeKey: string;
}

interface ScheduledClickEvent {
  time: string;
  accent: boolean;
}

export interface CompiledAudioEvent {
  timeTicks: number;
  durationTicks: number;
  midiNotes: number[];
  frequencies: number[];
  velocity: number;
  instrument: InstrumentId;
  runtimeKey: string;
  sourceId: string;
  source: "chord" | "track";
}

export interface CompiledProjectAudio {
  events: CompiledAudioEvent[];
  totalBeats: number;
}

export interface AudioEngineCallbacks {
  onPlayhead?: (beat: number) => void;
  onStateChange?: (state: AudioEngineState) => void;
  onEnded?: () => void;
  onError?: (error: Error) => void;
}

export type AudioEngineState = "idle" | "ready" | "playing" | "paused" | "disposed";

export interface AudioEngineInitOptions {
  latency?: "interactive" | "balanced" | "playback";
  lookAhead?: number;
}

export interface ProjectPlaybackOptions {
  audio?: AudioSettings;
  fromBeat?: number;
  callbacks?: AudioEngineCallbacks;
  startDelay?: number;
}

export interface ChordPreviewOptions {
  instrument?: InstrumentId;
  duration?: number;
  velocity?: number;
  inversion?: number;
  voicing?: ChordEvent["voicing"];
  octave?: number;
  project?: Pick<StudioProject, "context">;
}

export interface NotePreviewOptions {
  instrument?: InstrumentId;
  duration?: number;
  velocity?: number;
  project?: Pick<StudioProject, "context">;
}

export interface LiveNoteOptions extends NotePreviewOptions {
  pitchBendSemitones?: number;
}

export interface ResolveChordOptions {
  octave?: number;
  inversion?: number;
  voicing?: ChordEvent["voicing"];
  maxNotes?: number;
}

const isBrowser = () => typeof window !== "undefined" && typeof document !== "undefined";

const resumeToneContext = async (tone: ToneModule, timeoutMs = 1_500) => {
  let timeoutId: number | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = window.setTimeout(() => reject(new Error("The browser did not start audio. Click Enable audio and try again.")), timeoutMs);
  });
  try {
    await Promise.race([tone.start(), timeout]);
  } finally {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
  }
  if (tone.getContext().state !== "running") {
    throw new Error("Audio remains suspended. Check this site's audio permission and try again.");
  }
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const modulo = (value: number, modulus: number) => ((value % modulus) + modulus) % modulus;

const floorDiv = (value: number, divisor: number) => Math.floor(value / divisor);

const toTickTime = (ticks: number) => `${Math.max(0, Math.round(ticks))}i`;
const measureQuarterBeats = (meter: readonly [number, number]) => meter[0] * (4 / meter[1]);

const noteNameFromMidi = (midi: number, preferFlats = false) => {
  const sharpNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const flatNames = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
  const rounded = Math.round(midi);
  const pitchClass = (preferFlats ? flatNames : sharpNames)[modulo(rounded, 12)];
  const octave = Math.floor(rounded / 12) - 1;
  return `${pitchClass}${octave}`;
};

const noteWithOctaveToMidi = (pitchClass: string, octave: number) => Note.midi(`${pitchClass}${octave}`);

const spellMidiFromPitchClasses = (midi: number, pitchClasses: readonly string[], preferFlats = false) => {
  const conventionalOctave = Math.floor(Math.round(midi) / 12) - 1;
  for (const pitchClass of pitchClasses) {
    for (const octave of [conventionalOctave, conventionalOctave - 1, conventionalOctave + 1]) {
      const candidate = `${pitchClass}${octave}`;
      if (Note.midi(candidate) === Math.round(midi)) return candidate;
    }
  }
  return noteNameFromMidi(midi, preferFlats);
};

const splitSlashBass = (symbol: string) => {
  const match = symbol.trim().match(/\/([A-Ga-g](?:#{1,2}|b{1,2})?)$/);
  if (!match || match.index === undefined) return { chordSymbol: symbol.trim(), bass: undefined };
  return {
    chordSymbol: symbol.trim().slice(0, match.index),
    bass: `${match[1][0].toUpperCase()}${match[1].slice(1)}`,
  };
};

const fallbackChordPitchClasses = (symbol: string) => {
  const rootMatch = symbol.match(/^([A-Ga-g](?:#|b)?)/);
  if (!rootMatch) return [];
  const root = `${rootMatch[1][0].toUpperCase()}${rootMatch[1].slice(1)}`;
  const rootMidi = noteWithOctaveToMidi(root, 4);
  if (rootMidi === null) return [];
  const lower = symbol.toLowerCase();
  const intervals = lower.includes("dim") || lower.includes("o")
    ? [0, 3, 6]
    : lower.includes("aug") || lower.includes("+")
      ? [0, 4, 8]
      : /^([A-G](?:#|b)?)m(?!aj)/i.test(symbol)
        ? [0, 3, 7]
        : [0, 4, 7];
  return intervals.map((interval) => noteNameFromMidi(rootMidi + interval).replace(/-?\d+$/, ""));
};

/**
 * Resolves a chord symbol to ordered MIDI notes. The function is pure and is
 * shared by playback and file exporters.
 */
export const resolveChordMidiNotes = (
  symbol: string,
  options: ResolveChordOptions = {},
): number[] => {
  const octave = options.octave ?? 3;
  const inversion = Math.max(0, Math.floor(options.inversion ?? 0));
  const voicing = options.voicing ?? "close";
  const { chordSymbol, bass } = splitSlashBass(symbol);
  const chord = Chord.get(chordSymbol);
  const pitchClasses = chord.empty ? fallbackChordPitchClasses(chordSymbol) : chord.notes;
  if (pitchClasses.length === 0) return [];

  const tonic = chord.empty ? pitchClasses[0] : chord.tonic ?? pitchClasses[0];
  const tonicMidi = noteWithOctaveToMidi(tonic, octave);
  if (tonicMidi === null) return [];

  const notes: number[] = [];
  for (const pitchClass of pitchClasses) {
    let midi = noteWithOctaveToMidi(pitchClass, octave);
    if (midi === null) continue;
    while (midi < tonicMidi || (notes.length > 0 && midi <= notes.at(-1)!)) midi += 12;
    notes.push(midi);
  }

  if (bass) {
    let bassMidi = noteWithOctaveToMidi(bass, octave - 1);
    if (bassMidi !== null) {
      while (bassMidi >= notes[0]) bassMidi -= 12;
      const withoutDuplicateBass = notes.filter((note) => modulo(note, 12) !== modulo(bassMidi!, 12));
      notes.splice(0, notes.length, bassMidi, ...withoutDuplicateBass);
    }
  }

  for (let index = 0; index < inversion && notes.length > 1; index += 1) {
    const note = notes.shift();
    if (note !== undefined) notes.push(note + 12);
  }

  if (voicing === "open" && notes.length > 2) {
    for (let index = 1; index < notes.length; index += 2) notes[index] += 12;
    notes.sort((left, right) => left - right);
  } else if (voicing === "drop2" && notes.length >= 4) {
    notes[notes.length - 2] -= 12;
    notes.sort((left, right) => left - right);
  } else if (voicing === "drop3" && notes.length >= 4) {
    notes[notes.length - 3] -= 12;
    notes.sort((left, right) => left - right);
  }

  const maxNotes = Math.max(1, options.maxNotes ?? 8);
  return notes.slice(0, maxNotes);
};

const JUST_RATIOS = [1, 16 / 15, 9 / 8, 6 / 5, 5 / 4, 4 / 3, 45 / 32, 3 / 2, 8 / 5, 5 / 3, 9 / 5, 15 / 8];
const PYTHAGOREAN_RATIOS = [1, 256 / 243, 9 / 8, 32 / 27, 81 / 64, 4 / 3, 729 / 512, 3 / 2, 128 / 81, 27 / 16, 16 / 9, 243 / 128];

const ratioForTunedMidi = (midi: number, tonicPitchClass: number, ratios: number[]) => {
  const delta = midi - tonicPitchClass;
  return 2 ** floorDiv(delta, 12) * ratios[modulo(delta, 12)];
};

/** Returns a frequency anchored to the project's concert A. */
export const midiToFrequency = (
  midi: number,
  concertPitch = 440,
  temperament: TemperamentId = "12-tet",
  tonic = "C",
) => {
  if (!Number.isFinite(midi)) return concertPitch;
  if (temperament === "19-tet" || temperament === "24-tet") {
    const divisions = temperament === "19-tet" ? 19 : 24;
    const stepsFromA = Math.round(((midi - 69) * divisions) / 12);
    return concertPitch * 2 ** (stepsFromA / divisions);
  }
  if (temperament === "just" || temperament === "pythagorean") {
    const tonicMidi = Note.midi(`${tonic}0`) ?? 12;
    const tonicPitchClass = modulo(tonicMidi, 12);
    const ratios = temperament === "just" ? JUST_RATIOS : PYTHAGOREAN_RATIOS;
    const noteRatio = ratioForTunedMidi(midi, tonicPitchClass, ratios);
    const aRatio = ratioForTunedMidi(69, tonicPitchClass, ratios);
    return concertPitch * (noteRatio / aRatio);
  }
  return concertPitch * 2 ** ((midi - 69) / 12);
};

const instrumentOctave = (instrument: InstrumentId) => {
  if (instrument === "bass") return 2;
  if (instrument === "voices") return 3;
  return 3;
};

const defaultEnabledInstruments: InstrumentId[] = ["piano"];

export const getProjectDurationBeats = (project: StudioProject) => {
  const chordBeats = project.chords.reduce((total, chord) => total + Math.max(0, chord.beats), 0);
  const trackBeats = project.tracks.reduce(
    (maximum, track) => Math.max(maximum, ...track.notes.map((note) => note.start + note.duration), 0),
    0,
  );
  return Math.max(chordBeats, trackBeats);
};

/** Compiles project data without touching browser or Web Audio globals. */
export const compileProjectAudio = (
  project: StudioProject,
  audio?: AudioSettings,
): CompiledProjectAudio => {
  const events: CompiledAudioEvent[] = [];
  const enabledChordInstruments = audio
    ? (Object.values(audio.channels).filter((channel) => channel.enabled).map((channel) => channel.instrument))
    : defaultEnabledInstruments;
  const harmonyPattern = audio?.harmonyPattern ?? "block";
  const patternRate = clamp(audio?.patternRate ?? 0.5, 0.125, 4);

  let beat = 0;
  for (const chord of project.chords) {
    const durationBeats = Math.max(0.0625, chord.beats);
    const tuning = contextAtBeat(project, beat);
    const parsedChord = splitSlashBass(chord.symbol);
    const tonalChord = Chord.get(parsedChord.chordSymbol);
    const chordPitchClasses = [
      ...(parsedChord.bass ? [parsedChord.bass] : []),
      ...(tonalChord.empty ? fallbackChordPitchClasses(parsedChord.chordSymbol) : tonalChord.notes),
    ];
    const preferFlats = tuning.enharmonic === "flats" || (tuning.enharmonic === "contextual" && chord.symbol.includes("b"));
    for (const instrument of enabledChordInstruments) {
      let midiNotes = resolveChordMidiNotes(chord.symbol, {
        octave: instrumentOctave(instrument),
        inversion: chord.inversion,
        voicing: chord.voicing,
        maxNotes: instrument === "bass" ? 1 : instrument.includes("guitar") ? 6 : 8,
      });
      if (instrument === "bass" && midiNotes.length > 0) midiNotes = [Math.min(...midiNotes)];
      if (midiNotes.length === 0) continue;
      const pushEvent = (startBeat: number, eventDuration: number, eventNotes: number[], velocityScale = 1) => {
        events.push({
          timeTicks: Math.round(startBeat * ENGINE_PPQ),
          durationTicks: Math.max(1, Math.round(eventDuration * ENGINE_PPQ)),
          midiNotes: eventNotes,
          frequencies: eventNotes.map((midi) => {
            const spelling = spellMidiFromPitchClasses(midi, chordPitchClasses, preferFlats);
            return getNoteTuning(spelling, tuning)?.frequency ?? midiToFrequency(
              midi,
              tuning.concertPitch,
              tuning.temperament,
              tuning.tonic,
            );
          }),
          velocity: clamp(chord.velocity * velocityScale, 0.01, 1),
          instrument,
          runtimeKey: `channel:${instrument}`,
          sourceId: chord.id,
          source: "chord",
        });
      };

      if (harmonyPattern === "block") {
        pushEvent(beat, durationBeats, midiNotes);
        continue;
      }

      const ascending = [...midiNotes].sort((left, right) => left - right);
      const descending = [...ascending].reverse();
      const upDown = ascending.length > 2
        ? [...ascending, ...ascending.slice(1, -1).reverse()]
        : [...ascending, ...descending];
      const noteSequence = harmonyPattern === "arpeggio-down" ? descending : harmonyPattern === "arpeggio-up-down" ? upDown : ascending;
      const stepCount = Math.max(1, Math.ceil(durationBeats / patternRate));
      for (let stepIndex = 0; stepIndex < stepCount; stepIndex += 1) {
        const offset = stepIndex * patternRate;
        const remaining = durationBeats - offset;
        if (remaining <= 0) break;
        const eventDuration = Math.min(remaining, patternRate * (harmonyPattern === "pulse" ? 0.72 : 0.9));
        const eventNotes = harmonyPattern === "pulse"
          ? midiNotes
          : [noteSequence[stepIndex % noteSequence.length]];
        pushEvent(beat + offset, eventDuration, eventNotes, stepIndex % 2 === 0 ? 0.94 : 0.82);
      }
    }
    beat += durationBeats;
  }

  const hasSoloTrack = project.tracks.some((track) => track.solo && !track.muted && track.visible);
  for (const track of project.tracks) {
    if (!track.visible || track.muted || (hasSoloTrack && !track.solo)) continue;
    for (const note of track.notes) {
      const tuning = contextAtBeat(project, note.start);
      const tuned = getNoteTuning(note.note, tuning);
      const midi = tuned?.midi ?? Note.midi(note.note);
      if (midi === null || note.duration <= 0) continue;
      events.push({
        timeTicks: Math.max(0, Math.round(note.start * ENGINE_PPQ)),
        durationTicks: Math.max(1, Math.round(note.duration * ENGINE_PPQ)),
        midiNotes: [midi],
        frequencies: [tuned?.frequency ?? midiToFrequency(midi, tuning.concertPitch, tuning.temperament, tuning.tonic)],
        velocity: clamp(note.velocity, 0.01, 1),
        instrument: track.instrument,
        runtimeKey: `track:${track.id}`,
        sourceId: note.id,
        source: "track",
      });
    }
  }

  return {
    events: events.sort((left, right) => left.timeTicks - right.timeTicks),
    totalBeats: getProjectDurationBeats(project),
  };
};

const makeRuntimePatch = (
  tone: ToneModule,
  instrument: InstrumentId,
  channel: ToneChannel,
  nodes: DisposableToneObject[],
  trigger: RuntimePatch["trigger"],
  releaseAll: RuntimePatch["releaseAll"],
  attack: RuntimePatch["attack"],
  release: RuntimePatch["release"],
): RuntimePatch => ({
  instrument,
  channel,
  trigger,
  attack,
  release,
  releaseAll,
  setMix: (volume, pan, muted, solo) => {
    channel.volume.value = tone.gainToDb(Math.max(MIN_GAIN, clamp(volume, 0, 1)));
    channel.pan.value = clamp(pan, -1, 1);
    channel.mute = muted || volume <= 0;
    channel.solo = solo;
  },
  dispose: () => {
    for (const node of nodes.reverse()) {
      try {
        node.dispose();
      } catch {
        // Disposal should remain best-effort during route changes and HMR.
      }
    }
  },
});

const createPatch = (
  tone: ToneModule,
  instrumentId: InstrumentId,
  destination: ToneVolume,
  quality: AudioQuality = "standard",
): RuntimePatch => {
  const isStudio = quality === "studio";
  const channel = new tone.Channel({ volume: -6, pan: 0, mute: false, solo: false });
  channel.connect(destination);

  if (instrumentId === "bass") {
    const synth = new tone.MonoSynth({
      oscillator: { type: isStudio ? "sawtooth" : "square" },
      envelope: { attack: 0.01, decay: 0.18, sustain: 0.62, release: 0.45 },
      filter: { type: "lowpass", Q: 1.4, rolloff: -24 },
      filterEnvelope: {
        attack: 0.005,
        decay: 0.16,
        sustain: 0.25,
        release: 0.4,
        baseFrequency: 90,
        octaves: isStudio ? 4.1 : 3.2,
      },
    });
    const compressor = new tone.Compressor({ threshold: -20, ratio: 4, attack: 0.01, release: 0.18 });
    synth.chain(compressor, channel);
    return makeRuntimePatch(
      tone,
      instrumentId,
      channel,
      [synth, compressor, channel],
      (notes, duration, time, velocity) => {
        const note = notes.length > 0 ? Math.min(...notes) : 55;
        synth.triggerAttackRelease(note, duration, time, velocity);
      },
      (time) => synth.triggerRelease(time),
      (notes, time, velocity) => synth.triggerAttack(notes.length > 0 ? Math.min(...notes) : 55, time, velocity),
      (_notes, time) => synth.triggerRelease(time),
    );
  }

  if (instrumentId === "pad") {
    const synth = new tone.PolySynth(tone.AMSynth, {
      harmonicity: 1.5,
      oscillator: { type: "sine" },
      envelope: { attack: 0.65, decay: 0.5, sustain: 0.72, release: 2.6 },
      modulation: { type: "triangle" },
      modulationEnvelope: { attack: 0.8, decay: 0.4, sustain: 0.6, release: 2.2 },
    });
    synth.maxPolyphony = isStudio ? 28 : 16;
    const filter = new tone.Filter({ frequency: isStudio ? 3400 : 2400, type: "lowpass", rolloff: -24, Q: 0.7 });
    const chorus = new tone.Chorus({ frequency: 0.35, delayTime: 5.5, depth: isStudio ? 0.48 : 0.24, wet: isStudio ? 0.38 : 0.16 }).start();
    const delay = new tone.FeedbackDelay({ delayTime: "8n.", feedback: isStudio ? 0.24 : 0.12, wet: isStudio ? 0.22 : 0.1 });
    synth.chain(filter, chorus, delay, channel);
    return makeRuntimePatch(
      tone,
      instrumentId,
      channel,
      [synth, filter, chorus, delay, channel],
      (notes, duration, time, velocity) => synth.triggerAttackRelease(notes, duration, time, velocity),
      (time) => synth.releaseAll(time),
      (notes, time, velocity) => synth.triggerAttack(notes, time, velocity),
      (notes, time) => synth.triggerRelease(notes, time),
    );
  }

  if (instrumentId === "voices") {
    const synth = new tone.PolySynth(tone.FMSynth, {
      harmonicity: 1.1,
      modulationIndex: isStudio ? 2.1 : 1.15,
      oscillator: { type: "sine" },
      envelope: { attack: 0.24, decay: 0.35, sustain: 0.68, release: 1.7 },
      modulation: { type: "sine" },
      modulationEnvelope: { attack: 0.35, decay: 0.25, sustain: 0.45, release: 1.4 },
    });
    synth.maxPolyphony = isStudio ? 28 : 16;
    const highpass = new tone.Filter({ frequency: 150, type: "highpass", rolloff: -12 });
    const lowpass = new tone.Filter({ frequency: 4800, type: "lowpass", rolloff: -12 });
    const chorus = new tone.Chorus({ frequency: 0.55, delayTime: 7, depth: isStudio ? 0.34 : 0.2, wet: isStudio ? 0.3 : 0.12 }).start();
    synth.chain(highpass, lowpass, chorus, channel);
    return makeRuntimePatch(
      tone,
      instrumentId,
      channel,
      [synth, highpass, lowpass, chorus, channel],
      (notes, duration, time, velocity) => synth.triggerAttackRelease(notes, duration, time, velocity),
      (time) => synth.releaseAll(time),
      (notes, time, velocity) => synth.triggerAttack(notes, time, velocity),
      (notes, time) => synth.triggerRelease(notes, time),
    );
  }

  const isAcoustic = instrumentId === "acoustic-guitar";
  const isClean = instrumentId === "clean-guitar";
  const isDistorted = instrumentId === "distorted-guitar";
  const isSynth = instrumentId === "synth";
  const synth = new tone.PolySynth(tone.Synth, {
    oscillator: {
      type: isDistorted || isSynth ? "sawtooth" : isClean || isAcoustic || isStudio ? "triangle" : "sine",
    },
    envelope: isAcoustic || isClean || isDistorted
      ? { attack: 0.004, decay: 0.32, sustain: isDistorted ? 0.34 : 0.12, release: isDistorted ? 0.72 : 0.48 }
      : isSynth
        ? { attack: 0.018, decay: 0.24, sustain: 0.55, release: 0.62 }
        : { attack: 0.004, decay: 0.7, sustain: 0.18, release: 1.05 },
  });
  synth.maxPolyphony = isDistorted ? (isStudio ? 20 : 14) : (isStudio ? 32 : 20);

  const nodes: DisposableToneObject[] = [synth];
  if (isAcoustic) {
    const eq = new tone.EQ3({ low: -2, mid: 1, high: 2, lowFrequency: 220, highFrequency: 2800 });
    const compressor = new tone.Compressor({ threshold: -18, ratio: 2.5, attack: 0.008, release: 0.14 });
    synth.chain(eq, compressor, channel);
    nodes.push(eq, compressor);
  } else if (isClean) {
    const chorus = new tone.Chorus({ frequency: 1.2, delayTime: 3.8, depth: isStudio ? 0.3 : 0.18, wet: isStudio ? 0.28 : 0.12 }).start();
    const filter = new tone.Filter({ frequency: 6100, type: "lowpass", rolloff: -12 });
    synth.chain(chorus, filter, channel);
    nodes.push(chorus, filter);
  } else if (isDistorted) {
    const distortion = new tone.Distortion({ distortion: isStudio ? 0.62 : 0.48, oversample: isStudio ? "4x" : "2x", wet: isStudio ? 0.76 : 0.58 });
    const cabinet = new tone.Filter({ frequency: 5200, type: "lowpass", rolloff: -24, Q: 0.8 });
    const compressor = new tone.Compressor({ threshold: -22, ratio: 5, attack: 0.006, release: 0.12 });
    synth.chain(distortion, cabinet, compressor, channel);
    nodes.push(distortion, cabinet, compressor);
  } else if (isSynth) {
    const filter = new tone.Filter({ frequency: 3400, type: "lowpass", rolloff: -24, Q: 2.2 });
    const delay = new tone.FeedbackDelay({ delayTime: "8n", feedback: isStudio ? 0.3 : 0.16, wet: isStudio ? 0.24 : 0.1 });
    synth.chain(filter, delay, channel);
    nodes.push(filter, delay);
  } else {
    const filter = new tone.Filter({ frequency: 6200, type: "lowpass", rolloff: -12, Q: 0.6 });
    const compressor = new tone.Compressor({ threshold: -19, ratio: 2.4, attack: 0.008, release: 0.22 });
    synth.chain(filter, compressor, channel);
    nodes.push(filter, compressor);
  }
  nodes.push(channel);

  return makeRuntimePatch(
    tone,
    instrumentId,
    channel,
    nodes,
    (notes, duration, time, velocity) => synth.triggerAttackRelease(notes, duration, time, velocity),
    (time) => synth.releaseAll(time),
    (notes, time, velocity) => synth.triggerAttack(notes, time, velocity),
    (notes, time) => synth.triggerRelease(notes, time),
  );
};

const shouldStrum = (instrument: InstrumentId) => instrument.includes("guitar");

export class HarmonyAudioEngine {
  private toneImport: Promise<ToneModule> | null = null;
  private tone: ToneModule | null = null;
  private master: ToneVolume | null = null;
  private limiter: ToneLimiter | null = null;
  private patches = new Map<InstrumentId, RuntimePatch>();
  private trackPatches = new Map<string, RuntimePatch>();
  private parts: RuntimePart[] = [];
  private transportEventIds: number[] = [];
  private callbacks: AudioEngineCallbacks = {};
  private _state: AudioEngineState = "idle";
  private totalBeats = 0;
  private patchQuality: AudioQuality = "standard";
  private currentProject: StudioProject | null = null;
  private currentAudio: AudioSettings | undefined;
  private pausedBeat = 0;
  private activeCountInBeats = 0;

  get state() {
    return this._state;
  }

  get initialized() {
    return this.tone !== null && this.master !== null;
  }

  static isSupported() {
    return isBrowser() && ("AudioContext" in window || "webkitAudioContext" in window);
  }

  /** Load the audio library ahead of the user gesture without creating a context. */
  preload() {
    if (!isBrowser()) return Promise.resolve();
    this.toneImport ??= import("tone");
    return this.toneImport.then(() => undefined);
  }

  setCallbacks(callbacks: AudioEngineCallbacks) {
    this.callbacks = callbacks;
  }

  private emitState(state: AudioEngineState) {
    this._state = state;
    this.callbacks.onStateChange?.(state);
  }

  async initialize(options: AudioEngineInitOptions = {}) {
    if (this._state === "disposed") throw new Error("This audio engine has been disposed.");
    if (!isBrowser()) throw new Error("Web Audio is only available in a browser.");
    if (this.initialized) {
      await resumeToneContext(this.tone!);
      return;
    }

    const tone = await (this.toneImport ??= import("tone"));
    if (!tone.supported) throw new Error("This browser does not support the Web Audio features required by Tone.js.");
    const context = new tone.Context({
      latencyHint: options.latency ?? "interactive",
      lookAhead: clamp(options.lookAhead ?? 0.05, 0, 0.25),
    });
    tone.setContext(context);
    await resumeToneContext(tone);

    const transport = tone.getTransport();
    transport.PPQ = ENGINE_PPQ;
    const limiter = new tone.Limiter(-1).toDestination();
    const master = new tone.Volume(-3);
    master.connect(limiter);

    this.tone = tone;
    this.master = master;
    this.limiter = limiter;
    this.emitState("ready");
  }

  setMasterVolume(volume: number) {
    if (!this.tone || !this.master) return;
    this.master.volume.value = this.tone.gainToDb(Math.max(MIN_GAIN, clamp(volume, 0, 1)));
    this.master.mute = volume <= 0;
  }

  updateMix(project: StudioProject, audio: AudioSettings) {
    this.setMasterVolume(audio.masterVolume);
    for (const instrument of INSTRUMENTS) {
      const patch = this.patches.get(instrument);
      const channel = audio.channels[instrument];
      if (patch) patch.setMix(channel.volume, channel.pan, !channel.enabled, false);
    }
    const hasSoloTrack = project.tracks.some((track) => track.visible && !track.muted && track.solo);
    for (const track of project.tracks) {
      const patch = this.trackPatches.get(`track:${track.id}`);
      if (!patch) continue;
      patch.setMix(track.volume, track.pan, !track.visible || track.muted || (hasSoloTrack && !track.solo), false);
    }
  }

  private getRequiredPatch(instrument: InstrumentId) {
    if (!this.tone || !this.master) throw new Error("Audio is not initialized.");
    let patch = this.patches.get(instrument);
    if (!patch) {
      patch = createPatch(this.tone, instrument, this.master, this.patchQuality);
      patch.setMix(instrument === "piano" ? 0.75 : 0.68, 0, false, false);
      this.patches.set(instrument, patch);
    }
    return patch;
  }

  setQuality(quality: AudioQuality) {
    if (quality === this.patchQuality) return;
    this.releaseAll();
    for (const patch of this.patches.values()) patch.dispose();
    this.patches.clear();
    for (const patch of this.trackPatches.values()) patch.dispose();
    this.trackPatches.clear();
    this.patchQuality = quality;
  }

  async previewChord(symbol: string, options: ChordPreviewOptions = {}) {
    await this.initialize();
    const tone = this.tone!;
    const instrument = options.instrument ?? "piano";
    const midiNotes = resolveChordMidiNotes(symbol, {
      octave: options.octave ?? instrumentOctave(instrument),
      inversion: options.inversion,
      voicing: options.voicing,
      maxNotes: instrument === "bass" ? 1 : 8,
    });
    if (midiNotes.length === 0) throw new Error(`Unable to parse chord '${symbol}'.`);
    const context = options.project?.context;
    const frequencies = midiNotes.map((midi) => midiToFrequency(
      midi,
      context?.concertPitch ?? 440,
      context?.temperament ?? "12-tet",
      context?.tonic ?? "C",
    ));
    const patch = this.getRequiredPatch(instrument);
    patch.channel.mute = false;
    patch.releaseAll(tone.now());
    this.triggerPatch(patch, frequencies, options.duration ?? 1.4, tone.now() + 0.02, options.velocity ?? 0.76);
  }

  async previewNote(note: string, options: NotePreviewOptions = {}) {
    await this.initialize();
    const context = options.project?.context;
    const tuningContext = {
      concertPitch: context?.concertPitch ?? 440,
      temperament: context?.temperament ?? "12-tet" as const,
      tonic: context?.tonic ?? "C",
    };
    const tuned = getNoteTuning(note, tuningContext);
    const midi = tuned?.midi ?? Note.midi(note);
    if (midi === null) throw new Error(`Unable to parse note '${note}'. Include an octave, for example C4.`);
    const tone = this.tone!;
    const instrument = options.instrument ?? "piano";
    const frequency = tuned?.frequency ?? midiToFrequency(
      midi,
      tuningContext.concertPitch,
      tuningContext.temperament,
      tuningContext.tonic,
    );
    const patch = this.getRequiredPatch(instrument);
    patch.channel.mute = false;
    this.triggerPatch(patch, [frequency], options.duration ?? 0.65, tone.now() + 0.01, options.velocity ?? 0.78);
  }

  async noteOn(note: string | number, options: LiveNoteOptions = {}) {
    await this.initialize();
    const context = options.project?.context;
    const tuningContext = {
      concertPitch: context?.concertPitch ?? 440,
      temperament: context?.temperament ?? "12-tet" as const,
      tonic: context?.tonic ?? "C",
    };
    const tuned = typeof note === "string" ? getNoteTuning(note, tuningContext) : null;
    const midi = typeof note === "number" ? note : tuned?.midi ?? Note.midi(note);
    if (midi === null || !Number.isFinite(midi)) throw new Error(`Unable to parse note '${note}'.`);
    const tone = this.tone!;
    const instrument = options.instrument ?? "piano";
    const bentMidi = midi + clamp(options.pitchBendSemitones ?? 0, -48, 48);
    const frequency = tuned && !options.pitchBendSemitones
      ? tuned.frequency
      : midiToFrequency(bentMidi, tuningContext.concertPitch, tuningContext.temperament, tuningContext.tonic);
    const patch = this.getRequiredPatch(instrument);
    patch.channel.mute = false;
    patch.attack([frequency], tone.now() + 0.005, clamp(options.velocity ?? 0.78, 0.01, 1));
  }

  async noteOff(note: string | number, options: LiveNoteOptions = {}) {
    if (!this.tone) return;
    const context = options.project?.context;
    const tuningContext = {
      concertPitch: context?.concertPitch ?? 440,
      temperament: context?.temperament ?? "12-tet" as const,
      tonic: context?.tonic ?? "C",
    };
    const tuned = typeof note === "string" ? getNoteTuning(note, tuningContext) : null;
    const midi = typeof note === "number" ? note : tuned?.midi ?? Note.midi(note);
    if (midi === null || !Number.isFinite(midi)) return;
    const instrument = options.instrument ?? "piano";
    const patch = this.patches.get(instrument);
    if (!patch) return;
    const bentMidi = midi + clamp(options.pitchBendSemitones ?? 0, -48, 48);
    const frequency = tuned && !options.pitchBendSemitones
      ? tuned.frequency
      : midiToFrequency(bentMidi, tuningContext.concertPitch, tuningContext.temperament, tuningContext.tonic);
    patch.release([frequency], this.tone.now() + 0.005);
  }

  releaseInstrument(instrument: InstrumentId) {
    if (!this.tone) return;
    this.patches.get(instrument)?.releaseAll(this.tone.now() + 0.005);
  }

  panicInstrument(instrument: InstrumentId) {
    if (!this.tone) return;
    const patch = this.patches.get(instrument);
    if (!patch) return;
    patch.channel.mute = true;
    patch.releaseAll(this.tone.now());
  }

  private triggerPatch(
    patch: RuntimePatch,
    notes: number[],
    duration: string | number,
    time: number,
    velocity: number,
  ) {
    if (!shouldStrum(patch.instrument) || notes.length < 2) {
      patch.trigger(notes, duration, time, velocity);
      return;
    }
    const spacing = patch.instrument === "acoustic-guitar" ? 0.018 : 0.012;
    notes.forEach((note, index) => patch.trigger([note], duration, time + index * spacing, velocity));
  }

  private clearPlaybackGraph() {
    if (this.tone) {
      const transport = this.tone.getTransport();
      for (const eventId of this.transportEventIds) transport.clear(eventId);
    }
    this.transportEventIds = [];
    for (const part of this.parts) part.dispose();
    this.parts = [];
    for (const patch of this.trackPatches.values()) patch.dispose();
    this.trackPatches.clear();
  }

  private releaseAll() {
    const time = this.tone?.now();
    for (const patch of this.patches.values()) patch.releaseAll(time);
    for (const patch of this.trackPatches.values()) patch.releaseAll(time);
  }

  async playProject(project: StudioProject, options: ProjectPlaybackOptions = {}) {
    await this.initialize();
    this.stop(false);
    const tone = this.tone!;
    const master = this.master!;
    const callbacks = options.callbacks ?? this.callbacks;
    this.callbacks = callbacks;
    this.currentProject = project;
    this.currentAudio = options.audio;
    const transport = tone.getTransport();
    const compiled = compileProjectAudio(project, options.audio);
    this.totalBeats = compiled.totalBeats;
    this.setQuality(options.audio?.quality ?? "standard");

    if (compiled.totalBeats <= 0 || compiled.events.length === 0) {
      this.clearPlaybackGraph();
      this.callbacks.onPlayhead?.(0);
      this.emitState("ready");
      this.callbacks.onEnded?.();
      return;
    }

    const requestedFromBeat = clamp(options.fromBeat ?? 0, 0, compiled.totalBeats);
    const fromBeat = requestedFromBeat >= compiled.totalBeats ? 0 : requestedFromBeat;
    const loopStart = clamp(project.loop.start, 0, compiled.totalBeats);
    const loopEnd = clamp(project.loop.end, loopStart, compiled.totalBeats);
    const loopEnabled = project.loop.enabled && loopEnd > loopStart;
    const countInBeats = Boolean(options.audio?.countIn)
      && !loopEnabled
      && fromBeat === 0
      ? measureQuarterBeats(project.context.meter)
      : 0;
    const countInTicks = Math.round(countInBeats * ENGINE_PPQ);
    this.activeCountInBeats = countInBeats;

    transport.bpm.value = clamp(project.context.tempo, 20, 400);
    transport.timeSignature = project.context.meter;
    transport.swing = clamp(project.context.swing, 0, 1);
    transport.loop = loopEnabled;
    transport.loopStart = toTickTime(loopStart * ENGINE_PPQ);
    transport.loopEnd = toTickTime(loopEnd * ENGINE_PPQ);
    if (options.audio) this.setMasterVolume(options.audio.masterVolume);

    for (const instrument of INSTRUMENTS) {
      const channel = options.audio?.channels[instrument];
      const enabled = channel?.enabled ?? instrument === "piano";
      if (!enabled) {
        this.patches.get(instrument)?.setMix(channel?.volume ?? 0.72, channel?.pan ?? 0, true, false);
        continue;
      }
      const patch = this.getRequiredPatch(instrument);
      patch.setMix(channel?.volume ?? 0.72, channel?.pan ?? 0, !enabled, false);
    }

    const activeTracks = project.tracks.filter((track) => track.visible && !track.muted);
    const hasSoloTrack = activeTracks.some((track) => track.solo);
    for (const track of activeTracks) {
      if (hasSoloTrack && !track.solo) continue;
      const patch = createPatch(tone, track.instrument, master, this.patchQuality);
      patch.setMix(track.volume, track.pan, track.muted, false);
      this.trackPatches.set(`track:${track.id}`, patch);
    }

    const grouped = new Map<string, ScheduledToneEvent[]>();
    for (const event of compiled.events) {
      const eventStartBeat = event.timeTicks / ENGINE_PPQ;
      const eventEndBeat = (event.timeTicks + event.durationTicks) / ENGINE_PPQ;
      if (eventEndBeat <= fromBeat) continue;
      const effectiveStartBeat = Math.max(eventStartBeat, fromBeat);
      const effectiveDurationTicks = Math.max(1, Math.round((eventEndBeat - effectiveStartBeat) * ENGINE_PPQ));
      const entry: ScheduledToneEvent = {
        time: toTickTime(Math.round(effectiveStartBeat * ENGINE_PPQ) + countInTicks),
        duration: toTickTime(effectiveDurationTicks),
        notes: event.frequencies,
        velocity: event.velocity,
        instrument: event.instrument,
        runtimeKey: event.runtimeKey,
      };
      const list = grouped.get(event.runtimeKey) ?? [];
      list.push(entry);
      grouped.set(event.runtimeKey, list);
    }

    for (const [runtimeKey, events] of grouped) {
      const patch = runtimeKey.startsWith("track:")
        ? this.trackPatches.get(runtimeKey)
        : this.patches.get(events[0].instrument);
      if (!patch) continue;
      const part = new tone.Part<ScheduledToneEvent>((time, event) => {
        this.triggerPatch(patch, event.notes, event.duration, time, event.velocity);
      }, events).start(0);
      this.parts.push(part);
    }

    if (options.audio?.metronome || countInBeats > 0) {
      const click = new tone.MembraneSynth({
        pitchDecay: 0.012,
        octaves: 2,
        oscillator: { type: "sine" },
        envelope: { attack: 0.001, decay: 0.035, sustain: 0, release: 0.02 },
      });
      click.connect(master);
      const barBeats = measureQuarterBeats(project.context.meter);
      const notatedBeat = quarterNotesPerMeterBeat(project.context.meter);
      const clickStep = isCompoundMeter(project.context.meter) ? notatedBeat * 3 : notatedBeat;
      const clickEvents: ScheduledClickEvent[] = [];
      const clickEnd = countInBeats + compiled.totalBeats;
      for (let beat = 0; beat < clickEnd; beat += clickStep) {
        if (beat < countInBeats || options.audio?.metronome) {
          clickEvents.push({
            time: toTickTime(beat * ENGINE_PPQ),
            accent: Math.abs(beat % barBeats) < 0.0001,
          });
        }
      }
      const clickPart = new tone.Part<ScheduledClickEvent>((time, event) => {
        click.triggerAttackRelease(event.accent ? "C6" : "C5", "32n", time, event.accent ? 0.72 : 0.46);
      }, clickEvents).start(0);
      this.parts.push(clickPart, click);
    }

    const playheadId = transport.scheduleRepeat((time) => {
      tone.getDraw().schedule(() => {
        this.callbacks.onPlayhead?.(Math.max(0, transport.ticks / ENGINE_PPQ - countInBeats));
      }, time);
    }, "16n");
    this.transportEventIds.push(playheadId);

    if (!transport.loop && compiled.totalBeats > 0) {
      const endedId = transport.scheduleOnce((time) => {
        tone.getDraw().schedule(() => {
          this.releaseAll();
          transport.pause();
          this.emitState("ready");
          this.callbacks.onPlayhead?.(compiled.totalBeats);
          this.pausedBeat = 0;
          this.callbacks.onEnded?.();
        }, time);
      }, toTickTime((compiled.totalBeats + countInBeats) * ENGINE_PPQ));
      this.transportEventIds.push(endedId);
    }

    const transportOffsetBeats = countInBeats > 0 ? 0 : fromBeat;
    transport.start(`+${Math.max(0.01, options.startDelay ?? 0.05)}`, toTickTime(transportOffsetBeats * ENGINE_PPQ));
    this.emitState("playing");
  }

  pause() {
    if (!this.tone || this._state !== "playing") return;
    this.pausedBeat = Math.max(0, this.tone.getTransport().ticks / ENGINE_PPQ - this.activeCountInBeats);
    this.tone.getTransport().pause();
    this.releaseAll();
    this.emitState("paused");
  }

  async resume() {
    if (!this.tone || this._state !== "paused" || !this.currentProject) return;
    await this.playProject(this.currentProject, {
      audio: this.currentAudio,
      fromBeat: this.pausedBeat,
      callbacks: this.callbacks,
      startDelay: 0.03,
    });
  }

  seek(beat: number) {
    if (!this.tone) return;
    this.releaseAll();
    const clampedBeat = clamp(beat, 0, Math.max(0, this.totalBeats));
    this.tone.getTransport().ticks = Math.round(clampedBeat * ENGINE_PPQ);
    this.callbacks.onPlayhead?.(clampedBeat);
  }

  setTempo(bpm: number, rampSeconds = 0) {
    if (!this.tone) return;
    const target = clamp(bpm, 20, 400);
    if (rampSeconds > 0) this.tone.getTransport().bpm.rampTo(target, rampSeconds);
    else this.tone.getTransport().bpm.value = target;
  }

  stop(resetPlayhead = true) {
    if (!this.tone) return;
    const transport = this.tone.getTransport();
    this.releaseAll();
    for (const patch of this.patches.values()) patch.channel.mute = true;
    for (const patch of this.trackPatches.values()) patch.channel.mute = true;
    transport.stop();
    transport.loop = false;
    this.clearPlaybackGraph();
    if (resetPlayhead) this.callbacks.onPlayhead?.(0);
    if (resetPlayhead) this.pausedBeat = 0;
    this.activeCountInBeats = 0;
    if (this._state !== "disposed") this.emitState("ready");
  }

  async dispose() {
    if (this._state === "disposed") return;
    this.stop(false);
    for (const patch of this.patches.values()) patch.dispose();
    this.patches.clear();
    this.master?.dispose();
    this.limiter?.dispose();
    this.master = null;
    this.limiter = null;
    const context = this.tone?.getContext();
    this.tone = null;
    if (context && !context.isOffline) {
      const closableContext = context as { close?: () => Promise<void> };
      await closableContext.close?.();
    }
    this.emitState("disposed");
  }
}

export const audioEngine = new HarmonyAudioEngine();
