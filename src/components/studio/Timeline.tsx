"use client";

import { DragEvent, FormEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { Copy, DotsSixVertical, Plus, Trash } from "@phosphor-icons/react";
import { useStudioStore } from "@/store/useStudioStore";
import { quarterNotesPerBar } from "@/lib/music/meter";
import { formatChordNotation } from "@/lib/music/notation";
import { contextAtBeat } from "@/lib/music/regions";

const parseSequence = (value: string) => value
  .replaceAll("|", " ")
  .replaceAll(",", " ")
  .split(/\s+/)
  .map((item) => item.trim())
  .filter(Boolean);

const CHORD_DRAG_TYPE = "application/x-harmonai-chord";
const POINTER_CHORD_INSERT_EVENT = "harmonai:insert-chord";
const DRAG_POSITION_EVENT = "harmonai:chord-drag-position";

export function Timeline() {
  const project = useStudioStore((state) => state.project);
  const playhead = useStudioStore((state) => state.playhead);
  const setPlayhead = useStudioStore((state) => state.setPlayhead);
  const addChordSequence = useStudioStore((state) => state.addChordSequence);
  const addChord = useStudioStore((state) => state.addChord);
  const selectChord = useStudioStore((state) => state.selectChord);
  const updateChord = useStudioStore((state) => state.updateChord);
  const removeChord = useStudioStore((state) => state.removeChord);
  const duplicateChord = useStudioStore((state) => state.duplicateChord);
  const moveChord = useStudioStore((state) => state.moveChord);
  const comparisonSlots = useStudioStore((state) => state.comparisonSlots);
  const activeComparison = useStudioStore((state) => state.activeComparison);
  const captureComparison = useStudioStore((state) => state.captureComparison);
  const activateComparison = useStudioStore((state) => state.activateComparison);
  const clearComparisons = useStudioStore((state) => state.clearComparisons);
  const [entry, setEntry] = useState("");
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndicatorIndex, setDropIndicatorIndex] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const chordRefs = useRef(new Map<string, HTMLElement>());

  const totalBeats = useMemo(() => Math.max(1, project.chords.reduce((sum, chord) => sum + chord.beats, 0)), [project.chords]);
  const chordStarts = useMemo(() => project.chords.reduce<{ starts: number[]; cursor: number }>(
    (state, chord) => ({
      starts: [...state.starts, state.cursor],
      cursor: state.cursor + Math.max(0.0625, chord.beats),
    }),
    { starts: [], cursor: 0 },
  ).starts, [project.chords]);
  const barBeats = quarterNotesPerBar(project.context.meter);
  const rulerMarks = Array.from({ length: Math.ceil(totalBeats / barBeats) + 1 }, (_, index) => index * barBeats);
  const selectedChord = project.chords.find((chord) => chord.id === project.selectedChordId) ?? null;
  const selectedChordIndex = selectedChord ? project.chords.findIndex((chord) => chord.id === selectedChord.id) : -1;
  const dropIndicatorPosition = dropIndicatorIndex === null ? null
    : `${(project.chords.slice(0, dropIndicatorIndex).reduce((sum, chord) => sum + chord.beats, 0) / totalBeats) * 100}%`;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const symbols = parseSequence(entry);
    if (!symbols.length) return;
    addChordSequence(symbols);
    setEntry("");
  };

  const focusChord = (id: string | undefined) => {
    if (!id) return;
    window.requestAnimationFrame(() => chordRefs.current.get(id)?.focus());
  };

  const duplicateAndFocus = (id: string, symbol: string) => {
    duplicateChord(id);
    setAnnouncement(`${symbol} duplicated.`);
    window.requestAnimationFrame(() => {
      const selectedId = useStudioStore.getState().project.selectedChordId ?? undefined;
      focusChord(selectedId);
    });
  };

  const deleteAndFocus = (id: string, symbol: string, index: number) => {
    const fallbackId = project.chords[index + 1]?.id ?? project.chords[index - 1]?.id;
    removeChord(id);
    setAnnouncement(`${symbol} deleted. Use Undo to restore it.`);
    focusChord(fallbackId);
  };

  const insertDroppedChord = (event: DragEvent<HTMLElement>, index: number) => {
    const symbol = event.dataTransfer.getData(CHORD_DRAG_TYPE);
    if (!symbol) return false;
    event.preventDefault();
    addChord(symbol, index);
    setAnnouncement(`${symbol} inserted at position ${index + 1}.`);
    return true;
  };

  useEffect(() => {
    const insertFromTonalMap = (event: Event) => {
      const detail = (event as CustomEvent<{ symbol?: unknown; index?: unknown }>).detail;
      if (typeof detail?.symbol !== "string" || !detail.symbol.trim() || typeof detail.index !== "number") return;
      const index = Math.max(0, Math.min(Math.round(detail.index), useStudioStore.getState().project.chords.length));
      addChord(detail.symbol, index);
      setAnnouncement(`${detail.symbol} inserted at position ${index + 1}.`);
    };
    window.addEventListener(POINTER_CHORD_INSERT_EVENT, insertFromTonalMap);
    return () => window.removeEventListener(POINTER_CHORD_INSERT_EVENT, insertFromTonalMap);
  }, [addChord]);

  useEffect(() => {
    const updateDropIndicator = (event: Event) => {
      const index = (event as CustomEvent<{ index?: unknown }>).detail?.index;
      setDropIndicatorIndex(typeof index === "number" && Number.isInteger(index)
        ? Math.max(0, Math.min(index, useStudioStore.getState().project.chords.length))
        : null);
    };
    window.addEventListener(DRAG_POSITION_EVENT, updateDropIndicator);
    return () => window.removeEventListener(DRAG_POSITION_EVENT, updateDropIndicator);
  }, []);

  const handleChordKeyDown = (event: KeyboardEvent<HTMLElement>, id: string, symbol: string, index: number) => {
    if (event.target !== event.currentTarget) return;

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      selectChord(id);
      if (event.key === "Enter" && project.selectedChordId === id) {
        window.requestAnimationFrame(() => chordRefs.current.get(id)?.querySelector<HTMLInputElement>(".inline-chord-input")?.focus());
      }
      return;
    }

    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const direction = event.key === "ArrowLeft" ? -1 : 1;
      const targetIndex = Math.max(0, Math.min(project.chords.length - 1, index + direction));
      if (targetIndex === index) return;

      if (event.altKey) {
        moveChord(index, targetIndex);
        setAnnouncement(`${symbol} moved to position ${targetIndex + 1}.`);
        focusChord(id);
      } else {
        const targetId = project.chords[targetIndex]?.id;
        selectChord(targetId ?? null);
        focusChord(targetId);
      }
      return;
    }

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d") {
      event.preventDefault();
      duplicateAndFocus(id, symbol);
      return;
    }

    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      deleteAndFocus(id, symbol, index);
    }
  };

  return (
    <section className="timeline-panel" aria-label="Chord sequence timeline">
      <p id="timeline-keyboard-help" className="sr-only">
        Use Left and Right Arrow to move between chords. Hold Alt with an arrow to reorder. Press Control or Command D to duplicate, and Delete or Backspace to remove. Undo restores changes.
      </p>
      <p className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</p>
      <div className="timeline-heading">
        <div>
          <span className="section-label">Sequence</span>
          <h2>Chord timeline</h2>
        </div>
        <div className="timeline-heading-actions">
          <div className="comparison-control" role="group" aria-label="Compare progression alternatives A and B">
            <span>A/B</span>
            {(["a", "b"] as const).map((slot) => (
              <span className="comparison-slot" key={slot}>
                <button
                  className={activeComparison === slot ? "is-active" : ""}
                  onClick={() => activateComparison(slot)}
                  disabled={!comparisonSlots[slot]}
                  aria-pressed={activeComparison === slot}
                  title={comparisonSlots[slot] ? `Load alternative ${slot.toUpperCase()}` : `Alternative ${slot.toUpperCase()} is empty`}
                >{slot.toUpperCase()}</button>
                <button onClick={() => captureComparison(slot)} title={`Store the current arrangement as ${slot.toUpperCase()}`}>Set</button>
              </span>
            ))}
            {(comparisonSlots.a || comparisonSlots.b) && <button className="comparison-clear" onClick={clearComparisons}>Clear</button>}
          </div>
          <form className="quick-entry" onSubmit={submit}>
            <label htmlFor="quick-chord-entry">Type a progression</label>
            <input
              id="quick-chord-entry"
              value={entry}
              onChange={(event) => setEntry(event.target.value)}
              placeholder="Dm7 | G7 | Cmaj9"
            />
            <button className="small-primary-button" type="submit"><Plus weight="bold" /> Add</button>
          </form>
        </div>
      </div>

      <div className="timeline-ruler">
        <span className="track-name">Chords</span>
        <div className="ruler-grid">
          {rulerMarks.map((beat, index) => (
            <span key={beat} style={{ left: `${(beat / totalBeats) * 100}%` }}>{index + 1}</span>
          ))}
          {(project.keyChanges ?? []).map((change) => (
            <button
              key={change.id}
              className="key-change-ruler-marker"
              style={{ left: `${Math.min(97, Math.max(0, change.beat / totalBeats * 100))}%` }}
              onClick={() => setPlayhead(change.beat)}
              title={`Go to ${change.tonic} ${change.mode} at beat ${change.beat}`}
              aria-label={`Key change to ${change.tonic} ${change.mode} at beat ${change.beat}`}
            >{change.tonic}</button>
          ))}
        </div>
      </div>

      <div className="timeline-track-row">
        <div className="track-label">
          <strong>Harmony</strong>
          <span>{totalBeats} beats</span>
        </div>
        <div
          className="chord-track"
          role="list"
          aria-label="Chords in sequence"
          data-chord-drop-index={project.chords.length}
          data-chord-drop-kind="append"
          onClick={(event) => event.currentTarget === event.target && selectChord(null)}
          onDragOver={(event) => {
            if (event.dataTransfer.types.includes(CHORD_DRAG_TYPE)) event.preventDefault();
          }}
          onDrop={(event) => {
            if (event.target !== event.currentTarget) return;
            insertDroppedChord(event, project.chords.length);
          }}
        >
          {dropIndicatorPosition && <div className="chord-drop-indicator" data-testid="chord-drop-indicator" style={{ left: dropIndicatorPosition }} aria-hidden="true"><span>Insert</span></div>}
          <div className="playhead" style={{ left: `${Math.min(100, (playhead / totalBeats) * 100)}%` }} aria-hidden="true" />
          {project.chords.map((chord, index) => {
            const selected = chord.id === project.selectedChordId;
            const displaySymbol = formatChordNotation(chord.symbol, contextAtBeat(project, chordStarts[index]));
            return (
              <article
                key={chord.id}
                className={`chord-block ${selected ? "is-selected" : ""}`}
                style={{ flexGrow: chord.beats, flexBasis: 0 }}
                data-chord-drop-index={index}
                data-chord-drop-kind="chord"
                ref={(element) => {
                  if (element) chordRefs.current.set(chord.id, element);
                  else chordRefs.current.delete(chord.id);
                }}
                role="listitem"
                aria-roledescription="editable chord"
                tabIndex={0}
                aria-current={selected ? "true" : undefined}
                aria-label={`${displaySymbol}, source symbol ${chord.symbol}, ${chord.beats} beats, position ${index + 1} of ${project.chords.length}`}
                aria-describedby="timeline-keyboard-help"
                aria-keyshortcuts="Enter Space Alt+ArrowLeft Alt+ArrowRight Control+D Meta+D Delete Backspace"
                onKeyDown={(event) => handleChordKeyDown(event, chord.id, chord.symbol, index)}
                onFocus={(event) => event.target === event.currentTarget && selectChord(chord.id)}
                draggable
                onDragStart={() => setDragIndex(index)}
                onDragEnd={() => setDragIndex(null)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  const bounds = event.currentTarget.getBoundingClientRect();
                  const insertionIndex = index + (event.clientX >= bounds.left + bounds.width / 2 ? 1 : 0);
                  if (insertDroppedChord(event, insertionIndex)) {
                    event.stopPropagation();
                    return;
                  }
                  if (dragIndex !== null) {
                    const movedSymbol = project.chords[dragIndex]?.symbol ?? "Chord";
                    moveChord(dragIndex, index);
                    setAnnouncement(`${movedSymbol} moved to position ${index + 1}.`);
                  }
                  setDragIndex(null);
                }}
                onClick={() => selectChord(chord.id)}
              >
                <span className="drag-handle" aria-hidden="true"><DotsSixVertical weight="bold" /></span>
                {selected ? (
                  <input
                    className="inline-chord-input"
                    value={chord.symbol}
                    onChange={(event) => updateChord(chord.id, { symbol: event.target.value })}
                    onClick={(event) => event.stopPropagation()}
                    aria-label="Chord symbol"
                  />
                ) : <strong>{displaySymbol}</strong>}
                <span className="chord-meta">{chord.beats} beats</span>
              </article>
            );
          })}
          {!project.chords.length && (
            <button className="empty-track-action" onClick={() => setEntry("Cmaj7 | Am7 | Dm7 | G7")}>Add your first chord</button>
          )}
        </div>
      </div>
      {selectedChord && (
        <section className="timeline-chord-editor" aria-label={`Edit ${selectedChord.symbol}`}>
          <strong>Editing <span>{formatChordNotation(selectedChord.symbol, contextAtBeat(project, chordStarts[selectedChordIndex]))}</span></strong>
          <label>Duration
            <select value={selectedChord.beats} onChange={(event) => updateChord(selectedChord.id, { beats: Number(event.target.value) })}>
              {[0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 8].map((beats) => <option key={beats} value={beats}>{beats} beats</option>)}
            </select>
          </label>
          <label>Inversion
            <select value={selectedChord.inversion} onChange={(event) => updateChord(selectedChord.id, { inversion: Number(event.target.value) })}>
              <option value={0}>Root position</option><option value={1}>1st inversion</option><option value={2}>2nd inversion</option><option value={3}>3rd inversion</option>
            </select>
          </label>
          <label>Voicing
            <select value={selectedChord.voicing} onChange={(event) => updateChord(selectedChord.id, { voicing: event.target.value as typeof selectedChord.voicing })}>
              <option value="close">Close</option><option value="open">Open</option><option value="drop2">Drop 2</option><option value="drop3">Drop 3</option>
            </select>
          </label>
          <span className="timeline-chord-editor-actions">
            <button onClick={() => duplicateAndFocus(selectedChord.id, selectedChord.symbol)}><Copy weight="bold" /> Duplicate</button>
            <button className="danger" onClick={() => deleteAndFocus(selectedChord.id, selectedChord.symbol, selectedChordIndex)}><Trash weight="bold" /> Delete</button>
          </span>
        </section>
      )}
    </section>
  );
}
