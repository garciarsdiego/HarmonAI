"use client";

import { Chord, Midi, Note } from "@tonaljs/tonal";
import type { KeyboardEvent } from "react";
import type { MusicalContext } from "@/lib/music/types";
import styles from "./Visualizer.module.css";

export interface PianoKeyboardProps {
  context: MusicalContext;
  selectedChord?: string | null;
  highlightedNotes?: readonly string[];
  range?: readonly [lowestMidi: number, highestMidi: number];
  showNoteLabels?: boolean;
  onSelectNote?: (note: string) => void;
  onPreviewNote?: (note: string) => void;
  className?: string;
}

interface PianoKey {
  midi: number;
  note: string;
  pitchClass: string;
  chroma: number;
  octave: number;
  black: boolean;
  x: number;
}

const WHITE_CHROMAS = new Set([0, 2, 4, 5, 7, 9, 11]);
const joinClasses = (...values: Array<string | false | null | undefined>) => values.filter(Boolean).join(" ");

const chordData = (symbol?: string | null) => {
  if (!symbol) return Chord.get("");
  return Chord.get(symbol.split("/")[0]);
};

const contextualSharps = (context: MusicalContext) => {
  if (context.enharmonic === "sharps") return true;
  if (context.enharmonic === "flats") return false;
  return !context.tonic.includes("b");
};

export function PianoKeyboard({
  context,
  selectedChord = null,
  highlightedNotes = [],
  range = [36, 83],
  showNoteLabels = true,
  onSelectNote,
  onPreviewNote,
  className,
}: PianoKeyboardProps) {
  const low = Math.max(0, Math.min(127, Math.round(range[0])));
  const high = Math.max(low, Math.min(127, Math.round(range[1])));
  const sharps = contextualSharps(context);
  const chord = chordData(selectedChord);
  const chordChromas = new Set(chord.notes.map((note) => Note.chroma(note)).filter((value): value is number => value !== null));
  const rootChroma = chord.tonic ? Note.chroma(chord.tonic) : null;
  const highlightedChromas = new Set(
    highlightedNotes.map((note) => Note.chroma(note)).filter((value): value is number => value !== null),
  );

  const whiteWidth = 32;
  const blackWidth = 20;
  const whiteHeight = 210;
  const blackHeight = 132;
  let whiteIndex = 0;
  const keys: PianoKey[] = [];

  for (let midi = low; midi <= high; midi += 1) {
    const note = Midi.midiToNoteName(midi, { sharps });
    const chroma = midi % 12;
    const black = !WHITE_CHROMAS.has(chroma);
    const x = black ? whiteIndex * whiteWidth - blackWidth / 2 : whiteIndex * whiteWidth;
    keys.push({
      midi,
      note,
      pitchClass: Midi.midiToNoteName(midi, { sharps, pitchClass: true }),
      chroma,
      octave: Math.floor(midi / 12) - 1,
      black,
      x,
    });
    if (!black) whiteIndex += 1;
  }

  const keyboardWidth = Math.max(whiteWidth, whiteIndex * whiteWidth);
  const activate = (event: KeyboardEvent<SVGGElement>, note: string) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onSelectNote?.(note);
    onPreviewNote?.(note);
  };

  const renderKey = (key: PianoKey) => {
    const isChordTone = chordChromas.has(key.chroma);
    const isRoot = rootChroma === key.chroma;
    const isHighlighted = highlightedChromas.has(key.chroma);
    const shouldLabel = showNoteLabels && (isChordTone || isHighlighted || key.chroma === 0);
    const groupClass = joinClasses(
      key.black ? styles.blackKey : styles.whiteKey,
      isChordTone && styles.keyChord,
      isHighlighted && styles.keyHighlighted,
      isRoot && styles.keyRoot,
    );

    return (
      <g
        key={key.midi}
        className={groupClass}
        role="button"
        tabIndex={0}
        aria-label={`${key.note}${isRoot ? ", chord root" : isChordTone ? ", chord tone" : ""}`}
        onClick={() => onSelectNote?.(key.note)}
        onPointerDown={() => onPreviewNote?.(key.note)}
        onKeyDown={(event) => activate(event, key.note)}
      >
        <rect
          className={key.black ? styles.blackKeyShape : styles.whiteKeyShape}
          x={key.x}
          y={0}
          width={key.black ? blackWidth : whiteWidth}
          height={key.black ? blackHeight : whiteHeight}
          rx={key.black ? 3 : 2}
        />
        {isRoot && (
          <circle
            className={styles.rootMark}
            cx={key.x + (key.black ? blackWidth : whiteWidth) / 2}
            cy={(key.black ? blackHeight : whiteHeight) - 24}
            r="3"
          />
        )}
        {shouldLabel && (
          <text
            className={styles.keyLabel}
            x={key.x + (key.black ? blackWidth : whiteWidth) / 2}
            y={(key.black ? blackHeight : whiteHeight) - 9}
          >
            {isChordTone || isHighlighted ? key.pitchClass : `C${key.octave}`}
          </text>
        )}
      </g>
    );
  };

  return (
    <section className={joinClasses(styles.visualizer, className)} aria-label="Piano keyboard visualizer">
      <header className={styles.header}>
        <div className={styles.headerCopy}>
          <p className={styles.eyebrow}>Voicing surface</p>
          <h2 className={styles.title}>Piano keyboard</h2>
          <p className={styles.subtitle}>Chord tones follow the selected harmony across every octave.</p>
        </div>
        <span className={styles.contextBadge}>{selectedChord || "No chord selected"}</span>
      </header>

      <div className={joinClasses(styles.canvas, styles.canvasTight)}>
        <svg
          className={styles.svg}
          viewBox={`0 0 ${keyboardWidth + 20} ${whiteHeight + 20}`}
          preserveAspectRatio="xMidYMid meet"
          role="group"
          aria-labelledby="piano-title piano-description"
        >
          <title id="piano-title">Piano view for {selectedChord || `${context.tonic} ${context.mode}`}</title>
          <desc id="piano-description">Interactive piano keys with chord roots, chord tones, and highlighted notes.</desc>
          <rect className={styles.keyboardFrame} x="1" y="1" width={keyboardWidth + 18} height={whiteHeight + 18} rx="7" />
          <g transform="translate(10 5)">
            {keys.filter((key) => !key.black).map(renderKey)}
            {keys.filter((key) => key.black).map(renderKey)}
          </g>
        </svg>
      </div>

      <footer className={styles.legend}>
        <span className={styles.legendItem}><span className={joinClasses(styles.legendSwatch, styles.swatchSelected)} />Root</span>
        <span className={styles.legendItem}><span className={joinClasses(styles.legendSwatch, styles.swatchPredominant)} />Chord tone</span>
        <span className={styles.legendItem}><span className={joinClasses(styles.legendSwatch, styles.swatchDominant)} />Highlighted</span>
        <span className={styles.hint}>Click a key or press Enter to audition it</span>
      </footer>
    </section>
  );
}
