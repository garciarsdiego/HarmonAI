"use client";

import { KeyboardEvent, type HTMLAttributes, type ReactNode, useEffect, useRef } from "react";
import { Midi } from "@tonaljs/tonal";
import { Columns, Guitar, MusicNotes, PianoKeys, ShareNetwork, SpinnerGap } from "@phosphor-icons/react";
import {
  CircleOfFifths,
  Fretboard,
  HarmonyGraph,
  PianoKeyboard,
  StaffView,
  type StaffVoice,
} from "@/components/visualizers";
import type { HarmonicAnalysis, HarmonicSuggestion, StudioProject, VisualizerId } from "@/lib/music/types";
import { useStudioStore } from "@/store/useStudioStore";

const views: Array<{ id: VisualizerId; label: string; icon: typeof PianoKeys }> = [
  { id: "circle", label: "Circle", icon: ShareNetwork },
  { id: "piano", label: "Piano", icon: PianoKeys },
  { id: "fretboard", label: "Fretboard", icon: Guitar },
  { id: "staff", label: "Staff", icon: MusicNotes },
  { id: "graph", label: "Graph", icon: SpinnerGap },
];

const fretboardTunings = [
  { label: "Standard", value: "E2 A2 D3 G3 B3 E4" },
  { label: "Drop D", value: "D2 A2 D3 G3 B3 E4" },
  { label: "DADGAD", value: "D2 A2 D3 G3 A3 D4" },
  { label: "7-string", value: "B1 E2 A2 D3 G3 B3 E4" },
  { label: "Bass", value: "E1 A1 D2 G2" },
];

function RovingVisualizerPane({ children, ...props }: { children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  const paneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const buttons = [...(paneRef.current?.querySelectorAll<HTMLElement>('[role="button"]') ?? [])];
    const focused = buttons.find((button) => button === document.activeElement);
    buttons.forEach((button, index) => { button.tabIndex = button === focused || (!focused && index === 0) ? 0 : -1; });
  }, [children]);

  const moveFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.getAttribute("role") !== "button" || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    const buttons = [...(event.currentTarget.querySelectorAll<HTMLElement>('[role="button"]'))];
    const current = buttons.indexOf(target);
    if (current < 0 || buttons.length === 0) return;
    event.preventDefault();
    const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
      : (current + (event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1) + buttons.length) % buttons.length;
    buttons.forEach((button, index) => { button.tabIndex = index === nextIndex ? 0 : -1; });
    buttons[nextIndex].focus();
  };

  return <div {...props} ref={paneRef} onKeyDown={moveFocus}>{children}</div>;
}

export function VisualizerWorkspace({
  project,
  analysis,
  suggestions,
  onSelectSymbol,
  onExploreSymbol,
  onInsertSymbol,
  onPreviewChord,
  onPreviewNote,
  onInsertNote,
}: {
  project: StudioProject;
  analysis: HarmonicAnalysis | null;
  suggestions: HarmonicSuggestion[];
  onSelectSymbol: (symbol: string) => void;
  onExploreSymbol: (symbol: string) => void;
  onInsertSymbol: (symbol: string) => void;
  onPreviewChord: (symbol: string) => void;
  onPreviewNote: (note: string) => void;
  onInsertNote: (note: string) => void;
}) {
  const view = useStudioStore((state) => state.view);
  const setView = useStudioStore((state) => state.setView);
  const selectedChord = project.chords.find((chord) => chord.id === project.selectedChordId)?.symbol ?? null;
  const suggestedChords = suggestions.flatMap((suggestion) => suggestion.chords).slice(0, 12);
  const progression = project.chords.map((chord) => chord.symbol);
  const fretboardTuning = (view.fretboardTuning || fretboardTunings[0].value).split(/\s+/).filter(Boolean);

  const activateView = (id: VisualizerId) => {
    setView({
      activeVisualizer: id,
      splitVisualizer: view.splitVisualizer === id ? view.activeVisualizer : view.splitVisualizer,
    });
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, id: VisualizerId) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const currentIndex = views.findIndex((item) => item.id === id);
    const nextIndex = event.key === "Home"
      ? 0
      : event.key === "End"
        ? views.length - 1
        : (currentIndex + (event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1) + views.length) % views.length;
    const next = views[nextIndex].id;
    activateView(next);
    window.requestAnimationFrame(() => document.getElementById(`visualizer-tab-${next}`)?.focus());
  };

  const staffVoices: StaffVoice[] = project.tracks
    .filter((track) => track.visible && track.notes.length)
    .map((track) => {
      let cursor = 0;
      const notes: Array<StaffVoice["notes"][number]> = [];
      for (const note of [...track.notes].sort((left, right) => left.start - right.start)) {
        if (note.start > cursor) notes.push({ pitch: "rest", duration: note.start - cursor });
        if (note.start < cursor) continue;
        notes.push({ pitch: note.note, duration: note.duration });
        cursor = note.start + note.duration;
      }
      return {
        id: track.id,
        name: track.name,
        clef: track.role === "bass" ? "bass" as const : "treble" as const,
        notes,
      };
    });

  const renderView = (id: VisualizerId) => {
    const common = {
      context: project.context,
      selectedChord,
    };

    switch (id) {
      case "circle":
        return <CircleOfFifths {...common} progression={progression} suggestedChords={suggestedChords} onSelectChord={onExploreSymbol} onInsertChord={onInsertSymbol} onPreviewChord={onPreviewChord} />;
      case "piano":
        return <PianoKeyboard {...common} highlightedNotes={analysis?.notes ?? []} onSelectNote={onInsertNote} onPreviewNote={onPreviewNote} />;
      case "fretboard":
        return <Fretboard {...common} tuning={fretboardTuning} capo={view.fretboardCapo ?? 0} highlightedNotes={analysis?.notes ?? []} showScaleTones={project.context.theoryDensity === "full"} onSelectNote={(position) => onInsertNote(position.note)} onPreviewNote={(position) => onPreviewNote(position.note)} />;
      case "staff":
        return <StaffView
          {...common}
          voices={staffVoices}
          chordSequence={progression}
          onSelectElement={(selection) => {
            const chord = selection.chordSymbols[0];
            if (chord) {
              onSelectSymbol(chord);
              return;
            }
            const midi = selection.midiNotes[0];
            if (midi !== undefined) onInsertNote(Midi.midiToNoteName(midi));
          }}
        />;
      case "graph":
        return <HarmonyGraph {...common} progression={progression} suggestedChords={suggestedChords} onSelectChord={onSelectSymbol} onInsertChord={onInsertSymbol} onPreviewChord={onPreviewChord} />;
    }
  };

  return (
    <section className="visualizer-workspace" aria-label="Linked music visualizations">
      <header className="visualizer-toolbar">
        <div className="view-tabs" role="tablist" aria-label="Visualizers">
          {views.map(({ id, label, icon: Icon }) => (
            <button
              id={`visualizer-tab-${id}`}
              key={id}
              className={view.activeVisualizer === id ? "is-active" : ""}
              onClick={() => activateView(id)}
              onKeyDown={(event) => handleTabKeyDown(event, id)}
              role="tab"
              aria-selected={view.activeVisualizer === id}
              aria-controls="visualizer-panel-primary"
              tabIndex={view.activeVisualizer === id ? 0 : -1}
              aria-label={`${label} visualizer`}
              title={label}
            >
              <Icon weight="bold" /> <span>{label}</span>
            </button>
          ))}
        </div>
        <div className="split-controls">
          {(view.activeVisualizer === "fretboard" || view.splitVisualizer === "fretboard") && (
            <span className="fretboard-toolbar-controls" role="group" aria-label="Fretboard setup">
              <select value={view.fretboardTuning || fretboardTunings[0].value} onChange={(event) => setView({ fretboardTuning: event.target.value })} aria-label="Fretboard tuning">
                {fretboardTunings.map((tuning) => <option key={tuning.value} value={tuning.value}>{tuning.label}</option>)}
              </select>
              <label>Capo <input type="number" min={0} max={12} value={view.fretboardCapo ?? 0} onChange={(event) => setView({ fretboardCapo: Math.max(0, Math.min(12, Number(event.target.value))) })} /></label>
            </span>
          )}
          <button
            className={`quiet-button ${view.splitVisualizer ? "is-active" : ""}`}
            onClick={() => setView({
              splitVisualizer: view.splitVisualizer
                ? null
                : (views.find((item) => item.id !== view.activeVisualizer)?.id ?? null),
            })}
            aria-pressed={Boolean(view.splitVisualizer)}
          >
            <Columns weight="bold" /> Split view
          </button>
          {view.splitVisualizer && (
            <select value={view.splitVisualizer} onChange={(event) => setView({ splitVisualizer: event.target.value as VisualizerId })} aria-label="Second visualizer">
              {views.filter((item) => item.id !== view.activeVisualizer).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          )}
        </div>
      </header>
      <div className={`visualizer-grid ${view.splitVisualizer ? "is-split" : ""}`}>
        <RovingVisualizerPane
          id="visualizer-panel-primary"
          className="visualizer-pane"
          data-view={view.activeVisualizer}
          role="tabpanel"
          aria-labelledby={`visualizer-tab-${view.activeVisualizer}`}
          tabIndex={0}
        >{renderView(view.activeVisualizer)}</RovingVisualizerPane>
        {view.splitVisualizer && (
          <RovingVisualizerPane className="visualizer-pane" data-view={view.splitVisualizer} role="region" aria-label={`Secondary ${view.splitVisualizer} visualizer`} tabIndex={0}>
            {renderView(view.splitVisualizer)}
          </RovingVisualizerPane>
        )}
      </div>
      <details className="visualizer-text-alternative">
        <summary>Text summary of the current visualization</summary>
        <dl>
          <div><dt>Tonal context</dt><dd>{project.context.tonic} {project.context.mode}, {project.context.meter[0]}/{project.context.meter[1]}, {project.context.temperament}</dd></div>
          <div><dt>Progression</dt><dd>{progression.length ? progression.join(" → ") : "No chords"}</dd></div>
          <div><dt>Selected harmony</dt><dd>{analysis ? `${analysis.normalizedSymbol}: ${analysis.function}, ${analysis.roman}, tones ${analysis.notes.join(", ")}` : "No chord selected"}</dd></div>
          <div><dt>Voices</dt><dd>{project.tracks.map((track) => `${track.name}: ${track.notes.length} notes${track.muted ? ", muted" : ""}`).join("; ") || "No voice tracks"}</dd></div>
        </dl>
      </details>
    </section>
  );
}
