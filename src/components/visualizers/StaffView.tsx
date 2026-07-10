"use client";

import { Chord, Scale } from "@tonaljs/tonal";
import { useEffect, useMemo, useRef, useState } from "react";
import type { MusicalContext } from "@/lib/music/types";
import { parseTuningNote } from "@/lib/music/tuning";
import styles from "./Visualizer.module.css";

export interface StaffNote {
  pitch: string;
  /** Duration in quarter-note beats. */
  duration: number;
  chord?: string;
}

export interface StaffVoice {
  id: string;
  name: string;
  clef?: "treble" | "bass" | "alto" | "tenor";
  notes: readonly StaffNote[];
}

export interface StaffSelection {
  type: string;
  name: string;
  measure: number;
  voice: number;
  sourceStart: number;
  sourceEnd: number;
  midiNotes: number[];
  chordSymbols: string[];
}

export interface StaffViewProps {
  context: MusicalContext;
  selectedChord?: string | null;
  /** Raw ABC notation takes precedence over generated voices. */
  abc?: string;
  voices?: readonly StaffVoice[];
  chordSequence?: readonly string[];
  onSelectElement?: (selection: StaffSelection) => void;
  onRenderError?: (message: string) => void;
  className?: string;
}

const joinClasses = (...values: Array<string | false | null | undefined>) => values.filter(Boolean).join(" ");

const abcMode = (mode: MusicalContext["mode"]) => {
  switch (mode) {
    case "minor":
    case "harmonic-minor":
    case "melodic-minor":
      return "m";
    case "dorian":
      return "dor";
    case "phrygian":
      return "phr";
    case "lydian":
      return "lyd";
    case "mixolydian":
      return "mix";
    case "locrian":
      return "loc";
    default:
      return "";
  }
};

const escapeLabel = (value: string) => value.replaceAll('"', "'").replaceAll("\\", "");
const safeVoiceId = (value: string, index: number) => value.replace(/[^A-Za-z0-9_-]/g, "-") || `voice-${index + 1}`;

const toAbcPitch = (pitch: string) => {
  if (pitch.toLowerCase() === "rest" || pitch.toLowerCase() === "z") return "z";
  const parsed = parseTuningNote(pitch);
  if (!parsed) return "z";
  const accidentalPrefix = [...parsed.accidentals].map((accidental) => {
    if (accidental === "#") return "^";
    if (accidental === "b") return "_";
    if (accidental === "^") return "^/";
    if (accidental === "v") return "_/";
    return "";
  }).join("");
  const letter = parsed.letter;
  const octave = parsed.octave;

  if (octave >= 5) return `${accidentalPrefix}${letter.toLowerCase()}${"'".repeat(Math.max(0, octave - 5))}`;
  if (octave <= 3) return `${accidentalPrefix}${letter}${",".repeat(4 - octave)}`;
  return `${accidentalPrefix}${letter}`;
};

const durationSuffix = (beats: number) => {
  if (!Number.isFinite(beats) || beats <= 0) return "";
  if (Math.abs(beats - 1) < 0.001) return "";
  if (Number.isInteger(beats)) return String(beats);
  const denominator = Math.round(1 / beats);
  if (Math.abs(1 / denominator - beats) < 0.001) return `/${denominator}`;
  return `/${Math.max(1, Math.round(1 / beats))}`;
};

const chordToken = (symbol: string, beats: number) => {
  const chord = Chord.get(symbol.split("/")[0]);
  const pitches = chord.notes.length ? chord.notes : [chord.tonic || "C"];
  return `"${escapeLabel(symbol)}"[${pitches.map((note) => toAbcPitch(`${note}4`)).join("")}]${durationSuffix(beats)}`;
};

const voiceToAbc = (voice: StaffVoice, meterBeats: number, chordSequence: readonly string[]) => {
  let elapsed = 0;
  let measure = 0;
  const tokens: string[] = [];

  voice.notes.forEach((note, index) => {
    const chord = note.chord || (elapsed === 0 ? chordSequence[measure] : undefined);
    const annotation = chord ? `"${escapeLabel(chord)}"` : "";
    tokens.push(`${annotation}${toAbcPitch(note.pitch)}${durationSuffix(note.duration)}`);
    elapsed += note.duration;

    if (elapsed >= meterBeats - 0.001) {
      tokens.push("|");
      elapsed = 0;
      measure += 1;
    } else if (index === voice.notes.length - 1) {
      tokens.push("|");
    }
  });

  return tokens.length ? tokens.join(" ") : "z4 |";
};

const generatedAbc = (
  context: MusicalContext,
  selectedChord: string | null,
  voices: readonly StaffVoice[],
  chordSequence: readonly string[],
) => {
  const [beats, beatUnit] = context.meter;
  const measureQuarterBeats = beats * (4 / beatUnit);
  const key = `${context.tonic}${abcMode(context.mode)}`;
  const header = [
    "X:1",
    `M:${beats}/${beatUnit}`,
    "L:1/4",
    `Q:1/4=${context.tempo}`,
    `K:${key}`,
  ];

  if (voices.length) {
    const voiceDefinitions = voices.map((voice, index) =>
      `V:${safeVoiceId(voice.id, index)} clef=${voice.clef || (index === voices.length - 1 && voice.name.toLowerCase().includes("bass") ? "bass" : "treble")} name="${escapeLabel(voice.name)}"`,
    );
    const body = voices.map((voice, index) =>
      `[V:${safeVoiceId(voice.id, index)}] ${voiceToAbc(voice, measureQuarterBeats, chordSequence)}`,
    );
    return [...header, ...voiceDefinitions, ...body].join("\n");
  }

  const chords = chordSequence.length ? chordSequence : selectedChord ? [selectedChord] : [];
  if (chords.length) {
    return [...header, chords.map((symbol) => `${chordToken(symbol, measureQuarterBeats)} |`).join(" ")].join("\n");
  }

  const scale = Scale.get(`${context.tonic} ${context.mode.replaceAll("-", " ")}`);
  const notes = (scale.notes.length ? scale.notes : ["C", "D", "E", "F", "G", "A", "B"])
    .map((note, index) => `${toAbcPitch(`${note}${index > 6 ? 5 : 4}`)}${index === Math.max(0, Math.floor(measureQuarterBeats) - 1) ? " |" : ""}`)
    .join(" ");
  return [...header, `${notes} |`].join("\n");
};

export function StaffView({
  context,
  selectedChord = null,
  abc,
  voices = [],
  chordSequence = [],
  onSelectElement,
  onRenderError,
  className,
}: StaffViewProps) {
  const targetRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const notation = useMemo(
    () => abc || generatedAbc(context, selectedChord, voices, chordSequence),
    [abc, chordSequence, context, selectedChord, voices],
  );

  useEffect(() => {
    let cancelled = false;
    const target = targetRef.current;
    if (!target) return;
    target.replaceChildren();
    setError(null);

    void import("abcjs")
      .then(({ renderAbc }) => {
        if (cancelled || !targetRef.current) return;
        const rendered = renderAbc(targetRef.current, notation, {
          responsive: "resize",
          add_classes: true,
          ariaLabel: "Interactive music notation",
          foregroundColor: "#111111",
          selectionColor: "#1f6c9f",
          paddingtop: 12,
          paddingbottom: 12,
          paddingleft: 6,
          paddingright: 6,
          staffwidth: 920,
          clickListener: (abcElement, _tuneNumber, _classes, analysis) => {
            onSelectElement?.({
              type: abcElement.el_type,
              name: analysis.clickedName || analysis.name || abcElement.el_type,
              measure: analysis.measure,
              voice: analysis.voice,
              sourceStart: abcElement.startChar,
              sourceEnd: abcElement.endChar,
              midiNotes: abcElement.midiPitches?.map((pitch) => pitch.pitch) ?? [],
              chordSymbols: abcElement.chord?.map((chord) => chord.name) ?? [],
            });
          },
        });
        if (!rendered.length) throw new Error("The notation could not be rendered.");
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        const message = cause instanceof Error ? cause.message : "The notation could not be rendered.";
        setError(message);
        onRenderError?.(message);
      });

    return () => {
      cancelled = true;
    };
  }, [notation, onRenderError, onSelectElement]);

  return (
    <section className={joinClasses(styles.visualizer, className)} aria-label="Staff notation visualizer">
      <header className={styles.header}>
        <div className={styles.headerCopy}>
          <p className={styles.eyebrow}>Notation</p>
          <h2 className={styles.title}>Staff</h2>
          <p className={styles.subtitle}>Chord symbols and voices remain aligned to the current meter and key.</p>
        </div>
        <span className={styles.contextBadge}>{context.tonic} {context.mode} · {context.meter[0]}/{context.meter[1]}</span>
      </header>

      {error ? (
        <div className={styles.staffError} role="alert">Unable to draw this score: {error}</div>
      ) : (
        <div className={styles.staffSurface}>
          <div ref={targetRef} className={styles.abcTarget} aria-label="Rendered music staff" />
        </div>
      )}

      <footer className={styles.legend}>
        <span className={styles.legendItem}>{voices.length || 1} {voices.length === 1 ? "voice" : "voices"}</span>
        <span className={styles.legendItem}>{context.tempo} BPM</span>
        <span className={styles.legendItem}>A4 {context.concertPitch} Hz</span>
        <span className={styles.hint}>{onSelectElement ? "Select a note to add it at the playhead; select a chord symbol to inspect it" : "Read-only score preview"}</span>
      </footer>
    </section>
  );
}
