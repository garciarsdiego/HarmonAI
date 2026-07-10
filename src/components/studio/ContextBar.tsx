"use client";

import { useState } from "react";
import { Midi, Note } from "@tonaljs/tonal";
import { MODES, STYLES, TONICS } from "@/lib/music/catalog";
import type { ModeId, NotationMode, StyleId, TemperamentId } from "@/lib/music/types";
import { transposeChordSymbol } from "@/lib/music/theory";
import { useStudioStore } from "@/store/useStudioStore";

const meterOptions: Array<{ label: string; value: [number, number] }> = [
  { label: "4/4", value: [4, 4] },
  { label: "3/4", value: [3, 4] },
  { label: "6/8", value: [6, 8] },
  { label: "5/4", value: [5, 4] },
  { label: "7/8", value: [7, 8] },
];

function TempoInput({ tempo, onCommit }: { tempo: number; onCommit: (tempo: number) => void }) {
  const [draft, setDraft] = useState(String(tempo));

  const commit = () => {
    const parsedTempo = Number(draft);
    if (!Number.isFinite(parsedTempo)) {
      setDraft(String(tempo));
      return;
    }
    const nextTempo = Math.max(30, Math.min(260, Math.round(parsedTempo)));
    onCommit(nextTempo);
    setDraft(String(nextTempo));
  };

  return (
    <input
      type="number"
      min={30}
      max={260}
      step={1}
      inputMode="numeric"
      aria-label="Tempo in BPM"
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}

export function ContextBar() {
  const context = useStudioStore((state) => state.project.context);
  const updateContext = useStudioStore((state) => state.updateContext);
  const commitProject = useStudioStore((state) => state.commitProject);
  const [transposeWithKey, setTransposeWithKey] = useState(true);

  const changeTonic = (tonic: string) => {
    if (!transposeWithKey) {
      updateContext({ tonic });
      return;
    }
    const from = Note.chroma(context.tonic) ?? 0;
    const to = Note.chroma(tonic) ?? from;
    const semitones = ((to - from + 18) % 12) - 6;
    commitProject((project) => ({
      ...project,
      context: { ...project.context, tonic },
      chords: project.chords.map((chord) => ({
        ...chord,
        symbol: transposeChordSymbol(chord.symbol, semitones, project.context.enharmonic, tonic),
      })),
      tracks: project.tracks.map((track) => ({
        ...track,
        notes: track.notes.map((note) => {
          const midi = Note.midi(note.note);
          return midi === null ? note : { ...note, note: Midi.midiToNoteName(midi + semitones) };
        }),
      })),
      keyChanges: (project.keyChanges ?? []).map((change) => ({
        ...change,
        tonic: transposeChordSymbol(change.tonic, semitones, project.context.enharmonic, tonic),
      })),
    }));
  };

  return (
    <section className="context-bar" aria-label="Musical context">
      <label className="compact-field">
        <span>Key <input className="inline-option-check" type="checkbox" checked={transposeWithKey} onChange={(event) => setTransposeWithKey(event.target.checked)} aria-label="Transpose sequence when key changes" title="Transpose sequence when key changes" /></span>
        <select value={context.tonic} onChange={(event) => changeTonic(event.target.value)}>
          {TONICS.map((tonic) => <option key={tonic}>{tonic}</option>)}
        </select>
      </label>
      <label className="compact-field context-wide">
        <span>Mode</span>
        <select value={context.mode} onChange={(event) => updateContext({ mode: event.target.value as ModeId })}>
          {MODES.map((mode) => <option key={mode.id} value={mode.id}>{mode.label}</option>)}
        </select>
      </label>
      <label className="compact-field">
        <span>Meter</span>
        <select
          value={context.meter.join("/")}
          onChange={(event) => {
            const found = meterOptions.find((option) => option.label === event.target.value);
            if (found) updateContext({ meter: found.value });
          }}
        >
          {meterOptions.map((meter) => <option key={meter.label}>{meter.label}</option>)}
        </select>
      </label>
      <label className="compact-field tempo-field">
        <span>Tempo</span>
        <TempoInput key={context.tempo} tempo={context.tempo} onCommit={(tempo) => updateContext({ tempo })} />
      </label>
      <label className="compact-field">
        <span>Style</span>
        <select value={context.style} onChange={(event) => updateContext({ style: event.target.value as StyleId })}>
          {STYLES.map((style) => <option key={style.id} value={style.id}>{style.label}</option>)}
        </select>
      </label>
      <label className="compact-field context-wide">
        <span>Notation</span>
        <select value={context.notation} onChange={(event) => updateContext({ notation: event.target.value as NotationMode })}>
          <option value="letters">Chord symbols</option>
          <option value="solfege">Fixed-do</option>
          <option value="roman">Roman numerals</option>
          <option value="nashville">Nashville numbers</option>
          <option value="combined">Chord + Roman</option>
        </select>
      </label>
      <label className="compact-field context-wide">
        <span>Temperament</span>
        <select value={context.temperament} onChange={(event) => updateContext({ temperament: event.target.value as TemperamentId })}>
          <option value="12-tet">12-TET</option>
          <option value="just">Just intonation</option>
          <option value="pythagorean">Pythagorean</option>
          <option value="19-tet">19-TET</option>
          <option value="24-tet">24-TET</option>
        </select>
      </label>
      <label className="compact-field pitch-field">
        <span>A4</span>
        <input
          type="number"
          min={380}
          max={480}
          value={context.concertPitch}
          onChange={(event) => updateContext({ concertPitch: Math.max(380, Math.min(480, Number(event.target.value))) })}
        />
      </label>
    </section>
  );
}
