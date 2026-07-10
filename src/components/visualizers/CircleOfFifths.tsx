"use client";

import { Chord, Note } from "@tonaljs/tonal";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { MusicalContext } from "@/lib/music/types";
import { getScaleNotes } from "@/lib/music/theory";
import styles from "./Visualizer.module.css";

const POINTER_DRAG_THRESHOLD = 8;
const DRAG_POSITION_EVENT = "harmonai:chord-drag-position";

const FIFTHS = ["C", "G", "D", "A", "E", "B", "F#", "Db", "Ab", "Eb", "Bb", "F"] as const;
const RELATIVE_MINORS = ["Am", "Em", "Bm", "F#m", "C#m", "G#m", "D#m", "Bbm", "Fm", "Cm", "Gm", "Dm"] as const;
const FIFTH_DEGREES = ["I", "V", "II", "VI", "III", "VII", "#IV", "bII", "bVI", "bIII", "bVII", "IV"];

export interface CircleOfFifthsProps {
  context: MusicalContext;
  selectedChord?: string | null;
  progression?: readonly string[];
  suggestedChords?: readonly string[];
  onSelectChord?: (symbol: string) => void;
  onInsertChord?: (symbol: string) => void;
  onPreviewChord?: (symbol: string) => void;
  className?: string;
}

interface Point {
  x: number;
  y: number;
}

const polar = (cx: number, cy: number, radius: number, angle: number): Point => ({
  x: cx + Math.cos(angle) * radius,
  y: cy + Math.sin(angle) * radius,
});

const annularPath = (
  cx: number,
  cy: number,
  innerRadius: number,
  outerRadius: number,
  startAngle: number,
  endAngle: number,
) => {
  const outerStart = polar(cx, cy, outerRadius, startAngle);
  const outerEnd = polar(cx, cy, outerRadius, endAngle);
  const innerEnd = polar(cx, cy, innerRadius, endAngle);
  const innerStart = polar(cx, cy, innerRadius, startAngle);

  return [
    `M ${outerStart.x} ${outerStart.y}`,
    `A ${outerRadius} ${outerRadius} 0 0 1 ${outerEnd.x} ${outerEnd.y}`,
    `L ${innerEnd.x} ${innerEnd.y}`,
    `A ${innerRadius} ${innerRadius} 0 0 0 ${innerStart.x} ${innerStart.y}`,
    "Z",
  ].join(" ");
};

const chordRoot = (symbol?: string | null) => {
  if (!symbol) return "";
  const withoutBass = symbol.split("/")[0];
  return Chord.get(withoutBass).tonic || withoutBass.match(/^[A-G](?:#{1,2}|b{1,2})?/)?.[0] || "";
};

const isMinor = (symbol?: string | null) => {
  if (!symbol) return false;
  const chord = Chord.get(symbol.split("/")[0]);
  return chord.type.toLowerCase().includes("minor") || /^[A-G](?:#|b)?m(?!aj)/.test(symbol);
};

const samePitchClass = (left?: string | null, right?: string | null) => {
  if (!left || !right) return false;
  const leftChroma = Note.chroma(left);
  const rightChroma = Note.chroma(right);
  return leftChroma !== undefined && rightChroma !== undefined && leftChroma === rightChroma;
};

const modeLabel = (mode: MusicalContext["mode"]) =>
  mode
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

const joinClasses = (...values: Array<string | false | null | undefined>) => values.filter(Boolean).join(" ");

export function CircleOfFifths({
  context,
  selectedChord = null,
  progression = [],
  suggestedChords = [],
  onSelectChord,
  onInsertChord,
  className,
}: CircleOfFifthsProps) {
  const clickTimer = useRef<number | null>(null);
  const pointerDrag = useRef<{ symbol: string; startX: number; startY: number; moved: boolean } | null>(null);
  const suppressNextClick = useRef(false);
  const lastDropIndex = useRef<number | null>(null);
  const [dragPreview, setDragPreview] = useState<{ symbol: string; x: number; y: number } | null>(null);
  const cx = 260;
  const cy = 260;
  const selectedRoot = chordRoot(selectedChord);
  const selectedIsMinor = isMinor(selectedChord);
  const suggestedKeys = new Set(
    suggestedChords.map((symbol) => `${Note.chroma(chordRoot(symbol)) ?? "x"}:${isMinor(symbol) ? "m" : "M"}`),
  );
  const modePitchClasses = new Set(getScaleNotes(context).map((note) => Note.chroma(note)).filter((chroma): chroma is number => chroma !== undefined));
  const isInCurrentMode = (symbol: string) => {
    const notes = Chord.get(symbol).notes;
    return notes.length > 0 && notes.every((note) => {
      const chroma = Note.chroma(note);
      return chroma !== undefined && modePitchClasses.has(chroma);
    });
  };

  const chordPoint = (symbol: string) => {
    const root = chordRoot(symbol);
    const index = FIFTHS.findIndex((note) => samePitchClass(note, root));
    if (index < 0) return null;
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / 12;
    return polar(cx, cy, isMinor(symbol) ? 126 : 188, angle);
  };

  const routePoints = progression.map(chordPoint).filter((point): point is Point => point !== null);

  const activate = (event: KeyboardEvent<SVGGElement>, symbol: string) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (event.shiftKey) onInsertChord?.(symbol);
    else onSelectChord?.(symbol);
  };

  useEffect(() => () => {
    if (clickTimer.current !== null) window.clearTimeout(clickTimer.current);
  }, []);

  const selectAfterClickWindow = (symbol: string) => {
    if (suppressNextClick.current) {
      suppressNextClick.current = false;
      return;
    }
    if (clickTimer.current !== null) window.clearTimeout(clickTimer.current);
    clickTimer.current = window.setTimeout(() => {
      onSelectChord?.(symbol);
      clickTimer.current = null;
    }, 180);
  };

  const insertWithoutSingleClick = (symbol: string) => {
    if (clickTimer.current !== null) window.clearTimeout(clickTimer.current);
    clickTimer.current = null;
    onInsertChord?.(symbol);
  };

  const startPointerDrag = (event: PointerEvent<SVGGElement>, symbol: string) => {
    if (event.button !== 0) return;
    pointerDrag.current = { symbol, startX: event.clientX, startY: event.clientY, moved: false };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const resolveDropPosition = (clientX: number, clientY: number) => {
    const dropTarget = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>("[data-chord-drop-index]");
    if (!dropTarget) return null;
    const baseIndex = Number(dropTarget.dataset.chordDropIndex);
    if (!Number.isInteger(baseIndex) || baseIndex < 0) return null;
    const bounds = dropTarget.getBoundingClientRect();
    return dropTarget.dataset.chordDropKind === "chord" && clientX >= bounds.left + bounds.width / 2
      ? baseIndex + 1
      : baseIndex;
  };

  const updateDropPosition = (index: number | null) => {
    if (lastDropIndex.current === index) return;
    lastDropIndex.current = index;
    window.dispatchEvent(new CustomEvent(DRAG_POSITION_EVENT, { detail: { index } }));
  };

  const movePointerDrag = (event: PointerEvent<SVGGElement>) => {
    const drag = pointerDrag.current;
    if (!drag) return;
    if (!drag.moved) drag.moved = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) >= POINTER_DRAG_THRESHOLD;
    if (drag.moved) {
      setDragPreview({ symbol: drag.symbol, x: event.clientX, y: event.clientY });
      updateDropPosition(resolveDropPosition(event.clientX, event.clientY));
    }
  };

  const finishPointerDrag = (event: PointerEvent<SVGGElement>) => {
    const drag = pointerDrag.current;
    pointerDrag.current = null;
    setDragPreview(null);
    if (!drag?.moved) return;
    suppressNextClick.current = true;

    const index = resolveDropPosition(event.clientX, event.clientY);
    updateDropPosition(null);
    if (index === null) return;
    window.dispatchEvent(new CustomEvent("harmonai:insert-chord", { detail: { symbol: drag.symbol, index } }));
  };

  const cancelPointerDrag = () => {
    pointerDrag.current = null;
    setDragPreview(null);
    updateDropPosition(null);
  };

  return (
    <section className={joinClasses(styles.visualizer, className)} aria-label="Circle of fifths visualizer">
      <header className={styles.header}>
        <div className={styles.headerCopy}>
          <p className={styles.eyebrow}>Tonal map</p>
          <h2 className={styles.title}>Circle of fifths</h2>
          <p className={styles.subtitle}>Select to inspect, drag to place on the timeline, or double-click to append.</p>
        </div>
        <span className={styles.contextBadge}>{context.tonic} · {modeLabel(context.mode)}</span>
      </header>

      <div className={styles.canvas}>
        <svg className={styles.svg} viewBox="0 0 520 520" role="group" aria-labelledby="circle-title circle-description">
          <title id="circle-title">Circle of fifths for {context.tonic} {modeLabel(context.mode)}</title>
          <desc id="circle-description">Major keys on the outer ring and their relative minor keys on the inner ring.</desc>

          <circle className={styles.circleBase} cx={cx} cy={cy} r="228" />
          <circle className={styles.circleGuide} cx={cx} cy={cy} r="153" />
          <circle className={styles.circleGuide} cx={cx} cy={cy} r="98" />

          {FIFTHS.map((major, index) => {
            const minor = RELATIVE_MINORS[index];
            const centerAngle = -Math.PI / 2 + (index * Math.PI * 2) / 12;
            const gap = 0.014;
            const start = centerAngle - Math.PI / 12 + gap;
            const end = centerAngle + Math.PI / 12 - gap;
            const majorLabel = polar(cx, cy, 188, centerAngle);
            const minorLabel = polar(cx, cy, 126, centerAngle);
            const degreeLabel = polar(cx, cy, 216, centerAngle);
            const majorSelected = samePitchClass(major, selectedRoot) && !selectedIsMinor;
            const minorSelected = samePitchClass(minor.replace(/m$/, ""), selectedRoot) && selectedIsMinor;
            const current = samePitchClass(major, context.tonic);
            const majorSuggested = suggestedKeys.has(`${Note.chroma(major) ?? "x"}:M`);
            const minorSuggested = suggestedKeys.has(`${Note.chroma(minor.replace(/m$/, "")) ?? "x"}:m`);
            const majorInMode = isInCurrentMode(major);
            const minorInMode = isInCurrentMode(minor);

            return (
              <g key={major}>
                <g
                  className={styles.interactiveGroup}
                  role="button"
                  tabIndex={0}
                  aria-label={`${major} major${current ? ", tonic" : ""}${majorInMode ? ", in current mode" : ""}${majorSuggested ? ", suggested" : ""}${majorSelected ? ", selected" : ""}`}
                  onClick={() => selectAfterClickWindow(major)}
                  onDoubleClick={() => insertWithoutSingleClick(major)}
                  onPointerDown={(event) => startPointerDrag(event, major)}
                  onPointerMove={movePointerDrag}
                  onPointerUp={finishPointerDrag}
                  onPointerCancel={cancelPointerDrag}
                  onKeyDown={(event) => activate(event, major)}
                >
                  <path
                    className={joinClasses(
                      styles.circleSector,
                      styles.focusShape,
                      majorInMode && styles.circleSectorMode,
                      current && styles.circleSectorCurrent,
                      majorSuggested && styles.circleSectorSuggested,
                      majorSelected && styles.circleSectorSelected,
                    )}
                    d={annularPath(cx, cy, 154, 224, start, end)}
                  />
                  <text
                    className={joinClasses(styles.circleLabel, majorSelected && styles.circleSelectedText)}
                    x={majorLabel.x}
                    y={majorLabel.y + 5}
                  >
                    {major}
                  </text>
                  <text
                    className={joinClasses(styles.circleDegree, majorSelected && styles.circleSelectedText)}
                    x={degreeLabel.x}
                    y={degreeLabel.y + 3}
                  >
                    {FIFTH_DEGREES[index]}
                  </text>
                </g>

                <g
                  className={styles.interactiveGroup}
                  role="button"
                  tabIndex={0}
                  aria-label={`${minor.replace(/m$/, " minor")}${minorInMode ? ", in current mode" : ""}${minorSuggested ? ", suggested" : ""}${minorSelected ? ", selected" : ""}`}
                  onClick={() => selectAfterClickWindow(minor)}
                  onDoubleClick={() => insertWithoutSingleClick(minor)}
                  onPointerDown={(event) => startPointerDrag(event, minor)}
                  onPointerMove={movePointerDrag}
                  onPointerUp={finishPointerDrag}
                  onPointerCancel={cancelPointerDrag}
                  onKeyDown={(event) => activate(event, minor)}
                >
                  <path
                    className={joinClasses(
                      styles.circleSector,
                      styles.focusShape,
                      minorInMode && styles.circleSectorMode,
                      minorSuggested && styles.circleSectorSuggested,
                      minorSelected && styles.circleSectorSelected,
                    )}
                    d={annularPath(cx, cy, 99, 151, start, end)}
                  />
                  <text
                    className={joinClasses(styles.circleMinorLabel, minorSelected && styles.circleSelectedText)}
                    x={minorLabel.x}
                    y={minorLabel.y + 4}
                  >
                    {minor}
                  </text>
                </g>
              </g>
            );
          })}

          {routePoints.length > 1 && (
            <g aria-label="Current progression route">
              <polyline className={styles.route} points={routePoints.map((point) => `${point.x},${point.y}`).join(" ")} />
              {routePoints.map((point, index) => (
                <circle key={`${point.x}-${point.y}-${index}`} className={styles.routePoint} cx={point.x} cy={point.y} r="5" />
              ))}
            </g>
          )}

          <circle className={styles.circleCenter} cx={cx} cy={cy} r="82" />
          <text className={styles.circleCenterCaption} x={cx} y={cy - 27}>Current context</text>
          <text className={styles.circleCenterKey} x={cx} y={cy + 7}>{context.tonic}</text>
          <text className={styles.circleCenterMode} x={cx} y={cy + 29}>{modeLabel(context.mode)}</text>
        </svg>
      </div>

      {dragPreview && <div className={styles.dragPreview} style={{ left: dragPreview.x, top: dragPreview.y }} aria-hidden="true">Dragging {dragPreview.symbol}</div>}

      <footer className={styles.legend}>
        <span className={styles.legendItem}><span className={joinClasses(styles.legendSwatch, styles.swatchSelected)} />Selected</span>
        <span className={styles.legendItem}><span className={joinClasses(styles.legendSwatch, styles.swatchTonic)} />Tonic</span>
        <span className={styles.legendItem}><span className={joinClasses(styles.legendSwatch, styles.swatchPredominant)} />In mode</span>
        <span className={styles.legendItem}><span className={joinClasses(styles.legendSwatch, styles.swatchDominant)} />Suggested</span>
        <span className={styles.hint}>Drag to place · Shift + Enter inserts</span>
      </footer>
    </section>
  );
}
