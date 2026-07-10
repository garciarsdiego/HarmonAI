"use client";

import { Chord, Midi, Note, Scale } from "@tonaljs/tonal";
import type { KeyboardEvent } from "react";
import type { MusicalContext } from "@/lib/music/types";
import styles from "./Visualizer.module.css";

export interface FretboardPosition {
  note: string;
  pitchClass: string;
  stringIndex: number;
  fret: number;
}

export interface FretboardProps {
  context: MusicalContext;
  selectedChord?: string | null;
  highlightedNotes?: readonly string[];
  /** Tuning from the lowest-pitched string to the highest. */
  tuning?: readonly string[];
  frets?: number;
  capo?: number;
  showScaleTones?: boolean;
  onSelectNote?: (position: FretboardPosition) => void;
  onPreviewNote?: (position: FretboardPosition) => void;
  className?: string;
}

const DEFAULT_TUNING = ["E2", "A2", "D3", "G3", "B3", "E4"] as const;
const INLAY_FRETS = new Set([3, 5, 7, 9, 12, 15, 17, 19, 21, 24]);
const joinClasses = (...values: Array<string | false | null | undefined>) => values.filter(Boolean).join(" ");

const tonalModeName = (mode: MusicalContext["mode"]) => mode.replaceAll("-", " ");

const contextualSharps = (context: MusicalContext) => {
  if (context.enharmonic === "sharps") return true;
  if (context.enharmonic === "flats") return false;
  return !context.tonic.includes("b");
};

export function Fretboard({
  context,
  selectedChord = null,
  highlightedNotes = [],
  tuning = DEFAULT_TUNING,
  frets = 15,
  capo = 0,
  showScaleTones = false,
  onSelectNote,
  onPreviewNote,
  className,
}: FretboardProps) {
  const fretCount = Math.max(4, Math.min(24, Math.round(frets)));
  const safeCapo = Math.max(0, Math.min(fretCount, Math.round(capo)));
  const sharps = contextualSharps(context);
  const chord = selectedChord ? Chord.get(selectedChord.split("/")[0]) : Chord.get("");
  const scale = Scale.get(`${context.tonic} ${tonalModeName(context.mode)}`);
  const chordChromas = new Set(chord.notes.map((note) => Note.chroma(note)).filter((value): value is number => value !== null));
  const scaleChromas = new Set(scale.notes.map((note) => Note.chroma(note)).filter((value): value is number => value !== null));
  const highlightedChromas = new Set(
    highlightedNotes.map((note) => Note.chroma(note)).filter((value): value is number => value !== null),
  );
  const rootChroma = Note.chroma(chord.tonic || context.tonic);
  const spellingByChroma = new Map<number, string>();
  [...scale.notes, ...chord.notes].forEach((note) => {
    const chroma = Note.chroma(note);
    if (chroma !== null) spellingByChroma.set(chroma, Note.pitchClass(note));
  });

  const width = 1000;
  const height = 350;
  const nutX = 78;
  const endX = 970;
  const topY = 55;
  const bottomY = 300;
  const stringGap = tuning.length > 1 ? (bottomY - topY) / (tuning.length - 1) : 0;
  const fretWidth = (endX - nutX) / fretCount;
  const visualStrings = [...tuning].reverse();

  const fretLineX = (fret: number) => nutX + fret * fretWidth;
  const markerX = (fret: number) => (fret === 0 ? 41 : nutX + (fret - 0.5) * fretWidth);

  const activate = (event: KeyboardEvent<SVGGElement>, position: FretboardPosition) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onSelectNote?.(position);
    onPreviewNote?.(position);
  };

  return (
    <section className={joinClasses(styles.visualizer, className)} aria-label="Fretboard visualizer">
      <header className={styles.header}>
        <div className={styles.headerCopy}>
          <p className={styles.eyebrow}>Instrument map</p>
          <h2 className={styles.title}>Fretboard</h2>
          <p className={styles.subtitle}>Find playable chord tones without losing the tonal context.</p>
        </div>
        <span className={styles.contextBadge}>{selectedChord || `${context.tonic} ${context.mode}`} · {tuning.length} strings</span>
      </header>

      <div className={joinClasses(styles.canvas, styles.canvasTight)}>
        <svg className={styles.svg} viewBox={`0 0 ${width} ${height}`} role="group" aria-labelledby="fret-title fret-description">
          <title id="fret-title">Fretboard positions for {selectedChord || `${context.tonic} ${context.mode}`}</title>
          <desc id="fret-description">Interactive guitar-style fretboard showing chord, scale, and highlighted notes.</desc>
          <rect className={styles.fretboardFrame} x="10" y="20" width="980" height="310" rx="7" />

          {Array.from({ length: fretCount + 1 }, (_, fret) => (
            <line
              key={`fret-${fret}`}
              className={fret === 0 ? styles.nutLine : styles.fretLine}
              x1={fretLineX(fret)}
              x2={fretLineX(fret)}
              y1={topY - 14}
              y2={bottomY + 14}
            />
          ))}

          {safeCapo > 0 && (
            <line
              className={styles.capoLine}
              x1={fretLineX(safeCapo)}
              x2={fretLineX(safeCapo)}
              y1={topY - 18}
              y2={bottomY + 18}
              aria-label={`Capo at fret ${safeCapo}`}
            />
          )}

          {visualStrings.map((openNote, visualIndex) => {
            const sourceIndex = tuning.length - 1 - visualIndex;
            const openMidi = Midi.toMidi(openNote);
            const y = topY + visualIndex * stringGap;
            if (openMidi === null) return null;

            return (
              <g key={`${openNote}-${sourceIndex}`}>
                <text className={styles.stringLabel} x="65" y={y + 3}>{Note.pitchClass(openNote)}</text>
                <line
                  className={styles.stringLine}
                  x1="27"
                  x2={endX}
                  y1={y}
                  y2={y}
                  strokeWidth={1 + visualIndex * 0.22}
                />

                {Array.from({ length: fretCount + 1 }, (_, fret) => {
                  if ((safeCapo > 0 && fret < safeCapo) || (safeCapo > 0 && fret === 0)) return null;
                  const midi = openMidi + fret;
                  const chroma = midi % 12;
                  const isChordTone = chordChromas.has(chroma);
                  const isScaleTone = scaleChromas.has(chroma);
                  const isHighlighted = highlightedChromas.has(chroma);
                  const isRoot = rootChroma === chroma;
                  if (!isChordTone && !isHighlighted && !(isScaleTone && (showScaleTones || !selectedChord))) return null;

                  const note = Midi.midiToNoteName(midi, { sharps });
                  const pitchClass = spellingByChroma.get(chroma) || Midi.midiToNoteName(midi, { sharps, pitchClass: true });
                  const position: FretboardPosition = { note, pitchClass, stringIndex: sourceIndex, fret };

                  return (
                    <g
                      key={`${sourceIndex}-${fret}`}
                      className={joinClasses(
                        styles.noteMarker,
                        isChordTone && styles.noteChord,
                        isHighlighted && styles.noteHighlighted,
                        isRoot && styles.noteRoot,
                      )}
                      role="button"
                      tabIndex={0}
                      aria-label={`${note}, string ${sourceIndex + 1}, fret ${fret}${isRoot ? ", root" : isChordTone ? ", chord tone" : ", scale tone"}`}
                      onClick={() => onSelectNote?.(position)}
                      onPointerDown={() => onPreviewNote?.(position)}
                      onKeyDown={(event) => activate(event, position)}
                    >
                      <circle className={styles.noteMarkerCircle} cx={markerX(fret)} cy={y} r={isChordTone || isHighlighted ? 13 : 9} />
                      <text className={styles.noteText} x={markerX(fret)} y={y + 3}>{pitchClass}</text>
                    </g>
                  );
                })}
              </g>
            );
          })}

          {Array.from({ length: fretCount }, (_, index) => index + 1).map((fret) => (
            <g key={`number-${fret}`}>
              <text className={styles.fretNumber} x={markerX(fret)} y="323">{fret}</text>
              {INLAY_FRETS.has(fret) && (
                <>
                  <circle className={styles.positionDot} cx={markerX(fret)} cy={fret % 12 === 0 ? 177 : 178} r="4" />
                  {fret % 12 === 0 && <circle className={styles.positionDot} cx={markerX(fret)} cy="202" r="4" />}
                </>
              )}
            </g>
          ))}
        </svg>
      </div>

      <footer className={styles.legend}>
        <span className={styles.legendItem}><span className={joinClasses(styles.legendSwatch, styles.swatchSelected)} />Root</span>
        <span className={styles.legendItem}><span className={joinClasses(styles.legendSwatch, styles.swatchPredominant)} />Chord tone</span>
        <span className={styles.legendItem}><span className={joinClasses(styles.legendSwatch, styles.swatchDominant)} />Highlighted</span>
        {safeCapo > 0 && <span className={styles.legendItem}>Capo {safeCapo}</span>}
        <span className={styles.hint}>Tuning is provided low to high</span>
      </footer>
    </section>
  );
}
