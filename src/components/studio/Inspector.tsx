"use client";

import { type FocusEvent, type FormEvent, type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowsLeftRight,
  CaretDoubleRight,
  CheckCircle,
  MagicWand,
  Plus,
  SpeakerHigh,
  Sparkle,
  Trash,
  WarningCircle,
} from "@phosphor-icons/react";
import { formatChordNotation } from "@/lib/music/notation";
import { INSTRUMENTS } from "@/lib/music/catalog";
import { generateLocalSuggestions } from "@/lib/music/theory";
import { getNoteTuning, parseTuningNote, type TuningContext } from "@/lib/music/tuning";
import { createId, type HarmonicAnalysis, type HarmonicSuggestion, type SuggestionGoal, type TimedNote, type VoiceTrack } from "@/lib/music/types";
import type { VoiceLeadingResult } from "@/lib/music/voice-leading";
import { useStudioStore } from "@/store/useStudioStore";

export function Inspector({
  analysis,
  relatedKeys,
  localSuggestions,
  onPreviewChords,
  onInsertChord,
  onGenerateVoices,
  voiceReport,
}: {
  analysis: HarmonicAnalysis | null;
  relatedKeys: Array<{ label: string; tonic: string; mode: string }>;
  localSuggestions: HarmonicSuggestion[];
  onPreviewChords: (chords: string[]) => void;
  onInsertChord: (symbol: string) => void;
  onGenerateVoices: () => void;
  voiceReport?: VoiceLeadingResult | null;
}) {
  const view = useStudioStore((state) => state.view);
  const setView = useStudioStore((state) => state.setView);
  const inspectorTabs = ["inspect", "suggest", "voices"] as const;

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, tab: typeof inspectorTabs[number]) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const currentIndex = inspectorTabs.indexOf(tab);
    const nextIndex = event.key === "Home"
      ? 0
      : event.key === "End"
        ? inspectorTabs.length - 1
        : (currentIndex + (event.key === "ArrowLeft" ? -1 : 1) + inspectorTabs.length) % inspectorTabs.length;
    const next = inspectorTabs[nextIndex];
    setView({ inspectorTab: next });
    window.requestAnimationFrame(() => document.getElementById(`inspector-tab-${next}`)?.focus());
  };

  if (view.inspectorCollapsed) {
    return (
      <aside id="studio-inspector-panel" className="inspector inspector-collapsed" aria-label="Inspector collapsed">
        <button className="icon-button" onClick={() => setView({ inspectorCollapsed: false })} title="Open inspector" aria-label="Open inspector" aria-expanded="false" aria-controls="studio-inspector-panel">
          <CaretDoubleRight weight="bold" />
        </button>
      </aside>
    );
  }

  return (
    <aside id="studio-inspector-panel" className="inspector" aria-label="Inspector">
      <div className="inspector-tabs" role="tablist" aria-label="Inspector sections">
        {inspectorTabs.map((tab) => (
          <button
            id={`inspector-tab-${tab}`}
            key={tab}
            className={view.inspectorTab === tab ? "is-active" : ""}
            onClick={() => setView({ inspectorTab: tab })}
            onKeyDown={(event) => handleTabKeyDown(event, tab)}
            role="tab"
            aria-selected={view.inspectorTab === tab}
            aria-controls={`inspector-panel-${tab}`}
            tabIndex={view.inspectorTab === tab ? 0 : -1}
          >
            {tab[0].toUpperCase() + tab.slice(1)}
          </button>
        ))}
        <button className="icon-button small inspector-collapse" onClick={() => setView({ inspectorCollapsed: true })} title="Collapse inspector for a larger workspace" aria-label="Collapse inspector" aria-expanded="true" aria-controls="studio-inspector-panel">
          <CaretDoubleRight weight="bold" />
        </button>
      </div>
      <div
        id={`inspector-panel-${view.inspectorTab}`}
        className="inspector-content"
        role="tabpanel"
        aria-labelledby={`inspector-tab-${view.inspectorTab}`}
        tabIndex={0}
      >
        {view.inspectorTab === "inspect" && <InspectPanel analysis={analysis} relatedKeys={relatedKeys} onInsertChord={onInsertChord} />}
        {view.inspectorTab === "suggest" && (
          <SuggestionPanel localSuggestions={localSuggestions} onPreviewChords={onPreviewChords} />
        )}
        {view.inspectorTab === "voices" && <VoicesPanel onGenerate={onGenerateVoices} report={voiceReport} />}
      </div>
    </aside>
  );
}

function InspectPanel({ analysis, relatedKeys, onInsertChord }: {
  analysis: HarmonicAnalysis | null;
  relatedKeys: Array<{ label: string; tonic: string; mode: string }>;
  onInsertChord: (symbol: string) => void;
}) {
  const density = useStudioStore((state) => state.project.context.theoryDensity);
  if (!analysis) {
    return (
      <div className="inspector-empty">
        <ArrowsLeftRight weight="bold" />
        <strong>Select a chord</strong>
        <span>Its function, tones, tensions, scales, and related harmony will appear here.</span>
      </div>
    );
  }

  return (
    <div className="inspect-stack">
      <section className="analysis-hero">
        <div>
          <span className={`function-badge function-${analysis.function}`}>{analysis.function}</span>
          <h2>{analysis.normalizedSymbol}</h2>
          <p>{analysis.roman} · Nashville {analysis.nashville}</p>
        </div>
        <span className="degree-display">{analysis.degree ?? "–"}</span>
      </section>

      <button className="analysis-insert-button" onClick={() => onInsertChord(analysis.normalizedSymbol)}>
        <Plus weight="bold" /> Add {analysis.normalizedSymbol} to timeline
      </button>

      <section className="inspector-section">
        <h3>Chord tones</h3>
        <div className="note-token-row">{analysis.notes.map((note, index) => <span key={`${note}-${index}`} className={index === 0 ? "is-root" : ""}>{note}</span>)}</div>
        <dl className="compact-facts">
          <div><dt>Quality</dt><dd>{analysis.quality}</dd></div>
          <div><dt>Intervals</dt><dd>{analysis.intervals.join(" · ")}</dd></div>
          {analysis.bass && <div><dt>Bass</dt><dd>{analysis.bass}</dd></div>}
        </dl>
      </section>

      {density !== "essential" && <section className="inspector-section">
        <h3>Color and compatibility</h3>
        <div className="fact-group">
          <span>Tensions</span>
          <p>{analysis.tensions.length ? analysis.tensions.join(", ") : "No added tensions"}</p>
        </div>
        <div className="fact-group">
          <span>Compatible scales</span>
          <p>{analysis.compatibleScales.slice(0, 4).join(", ")}</p>
        </div>
        {density === "full" && analysis.avoidNotes.length > 0 && (
          <div className="analysis-warning"><WarningCircle weight="bold" /><span>Handle {analysis.avoidNotes.join(", ")} as passing tones in this context.</span></div>
        )}
      </section>}

      {density !== "essential" && <section className="inspector-section">
        <h3>Related tonalities</h3>
        <div className="related-key-list">
          {relatedKeys.slice(0, 6).map((key) => <span key={`${key.tonic}-${key.mode}-${key.label}`}><strong>{key.tonic}</strong><small>{key.label}</small></span>)}
        </div>
      </section>}

      {density === "full" && analysis.alternateSpellings.length > 0 && (
        <section className="inspector-section">
          <h3>Alternate spelling</h3>
          <div className="note-token-row">{analysis.alternateSpellings.map((item) => <span key={item}>{item}</span>)}</div>
        </section>
      )}
    </div>
  );
}

function SuggestionPanel({ localSuggestions, onPreviewChords }: {
  localSuggestions: HarmonicSuggestion[];
  onPreviewChords: (chords: string[]) => void;
}) {
  const project = useStudioStore((state) => state.project);
  const addChordSequence = useStudioStore((state) => state.addChordSequence);
  const setTracks = useStudioStore((state) => state.setTracks);
  const suggestions = useStudioStore((state) => state.suggestions);
  const setSuggestions = useStudioStore((state) => state.setSuggestions);
  const loading = useStudioStore((state) => state.suggestionsLoading);
  const setLoading = useStudioStore((state) => state.setSuggestionsLoading);
  const error = useStudioStore((state) => state.suggestionsError);
  const setError = useStudioStore((state) => state.setSuggestionsError);
  const auto = useStudioStore((state) => state.autoSuggestions);
  const setAuto = useStudioStore((state) => state.setAutoSuggestions);
  const [goal, setGoal] = useState<SuggestionGoal>("continue");
  const [mood, setMood] = useState("balanced");
  const [complexity, setComplexity] = useState(5);
  const [prompt, setPrompt] = useState("");
  const activeRequest = useRef<AbortController | null>(null);

  const contextualSuggestions = useMemo(
    () => generateLocalSuggestions(project, goal, complexity, mood),
    [complexity, goal, mood, project],
  );
  const theorySuggestions = contextualSuggestions.length ? contextualSuggestions : localSuggestions;
  const visibleSuggestions = suggestions.length ? suggestions : theorySuggestions;
  const localSignature = useMemo(() => theorySuggestions.map((item) => `${item.technique}:${item.chords.join(",")}`).join("|"), [theorySuggestions]);

  useEffect(() => {
    activeRequest.current?.abort();
    setSuggestions([]);
    setError(null);
  }, [complexity, goal, localSignature, mood, setError, setSuggestions]);

  const generate = useCallback(async () => {
    setLoading(true);
    setError(null);
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    try {
      const response = await fetch("/api/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ project, goal, mood, complexity, prompt: prompt || undefined, localSuggestions: theorySuggestions }),
        signal: controller.signal,
      });
      const data = await response.json() as { suggestions?: HarmonicSuggestion[]; error?: string };
      if (!response.ok || !data.suggestions) throw new Error(data.error || "AI suggestions are unavailable.");
      setSuggestions([...data.suggestions, ...theorySuggestions.slice(0, 2)]);
    } catch (requestError) {
      if (requestError instanceof DOMException && requestError.name === "AbortError") return;
      setSuggestions(theorySuggestions);
      setError(requestError instanceof Error ? requestError.message : "AI suggestions are unavailable. Theory suggestions remain active.");
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setLoading(false);
      }
    }
  }, [complexity, goal, mood, project, prompt, setError, setLoading, setSuggestions, theorySuggestions]);

  useEffect(() => () => activeRequest.current?.abort(), []);

  useEffect(() => {
    if (!auto) return;
    const timeout = window.setTimeout(() => void generate(), 1400);
    return () => window.clearTimeout(timeout);
  }, [auto, generate]);

  const apply = (suggestion: HarmonicSuggestion) => {
    if (goal === "voices") {
      if (!suggestion.voiceNotes?.length) {
        setError("This voice suggestion did not include playable notes.");
        return;
      }
      let start = 0;
      const notes = project.chords.slice(0, suggestion.voiceNotes.length).map((chord, index) => {
        const timed = {
          id: createId("note"),
          note: suggestion.voiceNotes![index],
          start,
          duration: Math.max(0.25, chord.beats),
          velocity: 0.74,
        };
        start += Math.max(0.25, chord.beats);
        return timed;
      });
      const target = project.tracks.find((track) => track.role === "voice");
      if (target) {
        setTracks(project.tracks.map((track) => track.id === target.id ? { ...track, notes } : track));
      } else {
        setTracks([...project.tracks, {
          id: createId("track"),
          name: "AI upper harmony",
          role: "voice",
          instrument: "voices",
          notes,
          volume: 0.72,
          pan: 0.14,
          muted: false,
          solo: false,
          visible: true,
          color: "green",
          range: { min: "A3", max: "C6" },
        }]);
      }
      setError(null);
      return;
    }
    addChordSequence(suggestion.chords, goal === "reharmonize");
  };

  return (
    <div className="suggestion-stack">
      <section className="suggestion-controls">
        <div className="two-field-grid">
          <label className="form-field"><span>Goal</span><select value={goal} onChange={(event) => setGoal(event.target.value as SuggestionGoal)}>
            <option value="continue">Continue</option><option value="reharmonize">Reharmonize</option><option value="tension">Add tension</option><option value="resolve">Resolve</option><option value="modulate">Modulate</option><option value="voices">Create voices</option>
          </select></label>
          <label className="form-field"><span>Mood</span><select value={mood} onChange={(event) => setMood(event.target.value)}>
            <option value="balanced">Balanced</option><option value="bright">Bright</option><option value="dark">Dark</option><option value="restless">Restless</option><option value="warm">Warm</option><option value="cinematic">Cinematic</option>
          </select></label>
        </div>
        <label className="form-field"><span>Complexity · {complexity}</span><input type="range" min={1} max={10} value={complexity} onChange={(event) => setComplexity(Number(event.target.value))} /></label>
        <label className="form-field"><span>Direction</span><textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Make the second half darker without changing the melody." rows={3} /></label>
        <div className="suggestion-action-row">
          <label className="switch-label"><input type="checkbox" checked={auto} onChange={(event) => setAuto(event.target.checked)} /><span>Auto</span></label>
          <button className="primary-button grow" onClick={generate} disabled={loading}><Sparkle weight="fill" /> {loading ? "Generating…" : "Generate with AI"}</button>
        </div>
        <small className="signature-note" title={localSignature}>Theory suggestions remain available offline.</small>
      </section>

      {error && <div className="inline-error" role="alert"><WarningCircle weight="bold" /> {error}</div>}

      <div className="suggestion-list" aria-busy={loading} aria-live="polite">
        {loading && !visibleSuggestions.length && [0, 1, 2].map((item) => <div className="suggestion-skeleton" key={item} />)}
        {visibleSuggestions.map((suggestion) => (
          <article className="suggestion-card" key={suggestion.id}>
            <header>
              <div><span className="source-label">{suggestion.source === "theory" ? "Theory" : "Theory + AI"}</span><h3>{suggestion.title}</h3></div>
              <span className="confidence" title="Confidence"><CheckCircle weight="fill" /> {Math.round(suggestion.confidence * 100)}%</span>
            </header>
            <p>{suggestion.description}</p>
            <div className="suggestion-chords">{suggestion.chords.map((chord, index) => <span key={`${chord}-${index}`}>{formatChordNotation(chord, project.context)}</span>)}</div>
            {goal === "voices" && suggestion.voiceNotes?.length ? <div className="suggestion-voice-notes" aria-label="Generated upper harmony notes">{suggestion.voiceNotes.join(" · ")}</div> : null}
            <details><summary>Why this works</summary><p>{suggestion.explanation}</p></details>
            <div className="suggestion-tags">{suggestion.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>
            <footer>
              <button className="quiet-button" onClick={() => onPreviewChords(suggestion.chords)}><SpeakerHigh weight="bold" /> Preview</button>
              <button className="small-primary-button" onClick={() => apply(suggestion)}><Plus weight="bold" /> Apply</button>
            </footer>
          </article>
        ))}
      </div>
    </div>
  );
}

function VoicesPanel({ onGenerate, report }: { onGenerate: () => void; report?: VoiceLeadingResult | null }) {
  const tracks = useStudioStore((state) => state.project.tracks);
  const tuningContext = useStudioStore((state) => state.project.context);
  const updateTrack = useStudioStore((state) => state.updateTrack);
  const removeTrack = useStudioStore((state) => state.removeTrack);
  const addVoiceTrack = useStudioStore((state) => state.addVoiceTrack);
  const [newTrackRole, setNewTrackRole] = useState<VoiceTrack["role"]>("voice");

  const voiceTracks = tracks;

  const addTrack = () => {
    const roleNumber = tracks.filter((track) => track.role === newTrackRole).length + 1;
    const defaults = newTrackRole === "bass"
      ? { name: `Bass ${roleNumber}`, instrument: "bass" as const, color: "red" as const, range: { min: "E1", max: "C4" } }
      : newTrackRole === "melody"
        ? { name: `Melody ${roleNumber}`, instrument: "piano" as const, color: "blue" as const, range: { min: "C4", max: "C6" } }
        : { name: `Voice ${roleNumber}`, instrument: "voices" as const, color: "green" as const, range: { min: "A3", max: "C6" } };
    addVoiceTrack({ role: newTrackRole, ...defaults });
  };

  return (
    <div className="voices-stack">
      <section className="voices-intro">
        <MagicWand weight="bold" />
        <div><strong>Voice leading</strong><span>Generate independent lines with close motion and range checks.</span></div>
      </section>
      <div className="voice-list">
        {voiceTracks.map((track: VoiceTrack) => (
          <article className="voice-channel" key={track.id} aria-label={`${track.name} ${track.role} track`}>
            <header>
              <input value={track.name} onChange={(event) => updateTrack(track.id, { name: event.target.value })} aria-label={`${track.name} name`} />
              <button className="icon-button small danger" onClick={() => removeTrack(track.id)} aria-label={`Remove ${track.name}`} title="Remove track; Undo is available"><Trash weight="bold" /></button>
            </header>
            <div className="voice-routing">
              <label><span>Role</span><select value={track.role} onChange={(event) => updateTrack(track.id, { role: event.target.value as VoiceTrack["role"] })} aria-label={`${track.name} role`}><option value="melody">Melody</option><option value="voice">Harmony voice</option><option value="bass">Bass</option></select></label>
              <label><span>Instrument</span><select value={track.instrument} onChange={(event) => updateTrack(track.id, { instrument: event.target.value as VoiceTrack["instrument"] })} aria-label={`${track.name} instrument`}>{INSTRUMENTS.map((instrument) => <option key={instrument.id} value={instrument.id}>{instrument.label}</option>)}</select></label>
              <label className="visibility-toggle"><input type="checkbox" checked={track.visible} onChange={(event) => updateTrack(track.id, { visible: event.target.checked })} aria-label={`${track.name} visible`} /> Visible</label>
            </div>
            <div className="voice-controls">
              <button
                className={track.muted ? "is-active" : ""}
                onClick={() => updateTrack(track.id, { muted: !track.muted })}
                aria-label={`${track.muted ? "Unmute" : "Mute"} ${track.name}`}
                aria-pressed={track.muted}
                title={`${track.muted ? "Unmute" : "Mute"} ${track.name}`}
              >M</button>
              <button
                className={track.solo ? "is-active" : ""}
                onClick={() => updateTrack(track.id, { solo: !track.solo })}
                aria-label={`${track.solo ? "Disable solo for" : "Solo"} ${track.name}`}
                aria-pressed={track.solo}
                title={`${track.solo ? "Disable solo for" : "Solo"} ${track.name}`}
              >S</button>
              <label><span>Vol</span><input type="range" min={0} max={1} step={0.01} value={track.volume} onChange={(event) => updateTrack(track.id, { volume: Number(event.target.value) })} aria-label={`${track.name} volume`} /></label>
              <label><span>Pan</span><input type="range" min={-1} max={1} step={0.01} value={track.pan} onChange={(event) => updateTrack(track.id, { pan: Number(event.target.value) })} aria-label={`${track.name} pan`} /></label>
            </div>
            <TrackRangeEditor
              key={`${track.id}:${track.range.min}:${track.range.max}`}
              trackId={track.id}
              trackName={track.name}
              range={track.range}
              noteCount={track.notes.length}
              tuningContext={tuningContext}
              onApply={(range) => updateTrack(track.id, { range })}
            />
            <TrackNoteEditor track={track} tuningContext={tuningContext} onUpdateTrack={(patch) => updateTrack(track.id, patch)} />
          </article>
        ))}
      </div>
      <div className="add-track-control">
        <label className="form-field"><span>New track role</span><select value={newTrackRole} onChange={(event) => setNewTrackRole(event.target.value as VoiceTrack["role"])}><option value="melody">Melody</option><option value="voice">Harmony voice</option><option value="bass">Bass</option></select></label>
        <button className="quiet-button" onClick={addTrack} aria-label={`Add ${newTrackRole} track`}><Plus weight="bold" /> Add track</button>
      </div>
      <button className="primary-button full-width" onClick={onGenerate}><MagicWand weight="fill" /> Generate voice leading</button>
      <div className="rule-summary"><CheckCircle weight="fill" /><span>{report ? `Motion ${report.motionScore}/100 · ${report.strategy.replaceAll("-", " ")} · ${report.violations.length} reported issue${report.violations.length === 1 ? "" : "s"}.` : "Parallel fifths and octaves are penalized. Common tones are preserved when practical."}</span></div>
      {report?.violations.length ? <ul className="voice-violation-list">{report.violations.slice(0, 12).map((violation) => <li key={violation}>{violation}</li>)}</ul> : null}
    </div>
  );
}

type RangeDraft = { min: string; max: string };

function TrackRangeEditor({ trackId, trackName, range, noteCount, tuningContext, onApply }: {
  trackId: string;
  trackName: string;
  range: VoiceTrack["range"];
  noteCount: number;
  tuningContext: TuningContext;
  onApply: (range: VoiceTrack["range"]) => void;
}) {
  const initialDraft = (): RangeDraft => ({ min: range.min, max: range.max });
  const [draft, setDraft] = useState<RangeDraft>(initialDraft);
  const [validation, setValidation] = useState<{ field: keyof RangeDraft; message: string } | null>(null);
  const errorId = `track-range-error-${trackId.replace(/[^a-z0-9_-]/gi, "-")}`;

  const validatePitch = (field: keyof RangeDraft) => {
    const raw = draft[field].trim();
    const normalized = `${raw.charAt(0).toUpperCase()}${raw.slice(1)}`;
    const parsed = parseTuningNote(normalized);
    if (!parsed) {
      setValidation({ field, message: `${field === "min" ? "Minimum" : "Maximum"} range needs a pitch from octave -1 to 9.` });
      return null;
    }
    if (!getNoteTuning(normalized, tuningContext)) {
      setValidation({
        field,
        message: parsed.hasQuarterTone
          ? "Quarter-tone ranges require 24-TET."
          : "This range pitch is unavailable in the current tuning context.",
      });
      return null;
    }
    return { normalized, parsed };
  };

  const apply = () => {
    const minimum = validatePitch("min");
    if (!minimum) return;
    const maximum = validatePitch("max");
    if (!maximum) return;
    if (minimum.parsed.midi > maximum.parsed.midi) {
      setValidation({ field: "max", message: "Maximum range must be at or above the minimum range." });
      return;
    }
    setValidation(null);
    const next = { min: minimum.normalized, max: maximum.normalized };
    if (next.min !== range.min || next.max !== range.max) onApply(next);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    apply();
  };

  const leaveRange = (event: FocusEvent<HTMLFormElement>) => {
    const nextTarget = event.relatedTarget;
    if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) apply();
  };

  const handleKeys = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      apply();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setDraft(initialDraft());
      setValidation(null);
    }
  };

  return (
    <form className="track-range-editor" aria-label={`${trackName} playable range`} onSubmit={submit} onBlur={leaveRange} onKeyDown={handleKeys} noValidate>
      <label><span>Range min</span><input value={draft.min} onChange={(event) => { setDraft((current) => ({ ...current, min: event.target.value })); if (validation?.field === "min") setValidation(null); }} aria-label={`${trackName} minimum pitch`} aria-invalid={validation?.field === "min" || undefined} aria-describedby={validation?.field === "min" ? errorId : undefined} /></label>
      <span className="track-note-count">{noteCount} {noteCount === 1 ? "note" : "notes"}</span>
      <label><span>Range max</span><input value={draft.max} onChange={(event) => { setDraft((current) => ({ ...current, max: event.target.value })); if (validation?.field === "max") setValidation(null); }} aria-label={`${trackName} maximum pitch`} aria-invalid={validation?.field === "max" || undefined} aria-describedby={validation?.field === "max" ? errorId : undefined} /></label>
      {validation && <p id={errorId} className="note-editor-error track-range-error" role="alert">{validation.message}</p>}
    </form>
  );
}

function TrackNoteEditor({ track, tuningContext, onUpdateTrack }: {
  track: VoiceTrack;
  tuningContext: TuningContext;
  onUpdateTrack: (patch: Partial<VoiceTrack>) => void;
}) {
  const notes = [...track.notes].sort((left, right) => left.start - right.start || left.note.localeCompare(right.note));

  const addNote = () => {
    const id = createId("note");
    const start = track.notes.reduce((latest, note) => Math.max(latest, note.start + note.duration), 0);
    const note: TimedNote = {
      id,
      note: track.range.min,
      start,
      duration: 1,
      velocity: 0.74,
    };
    onUpdateTrack({ notes: [...track.notes, note] });
    window.requestAnimationFrame(() => document.getElementById(`note-pitch-${id}`)?.focus());
  };

  const updateNote = (id: string, next: TimedNote) => {
    onUpdateTrack({
      notes: track.notes
        .map((note) => note.id === id ? next : note)
        .sort((left, right) => left.start - right.start || left.note.localeCompare(right.note)),
    });
  };

  const deleteNote = (id: string) => {
    const index = notes.findIndex((note) => note.id === id);
    const nextFocusId = notes[index + 1]?.id ?? notes[index - 1]?.id;
    onUpdateTrack({ notes: track.notes.filter((note) => note.id !== id) });
    window.requestAnimationFrame(() => {
      if (nextFocusId) document.getElementById(`note-pitch-${nextFocusId}`)?.focus();
      else document.getElementById(`add-note-${track.id}`)?.focus();
    });
  };

  return (
    <details className="track-note-editor">
      <summary><span>Note editor</span><small>{notes.length} {notes.length === 1 ? "note" : "notes"}</small></summary>
      <div className="track-note-editor-body">
        <p className="note-editor-help">Values use beats. In 24-TET, ^/v and 𝄲/𝄳 enter quarter-tones. Press Enter to apply and Escape to reset.</p>
        {!notes.length && <div className="note-editor-empty">No notes in this track yet.</div>}
        <div className="note-editor-list" aria-label={`${track.name} notes`}>
          {notes.map((note, index) => (
            <NoteEditorRow
              key={`${note.id}:${note.note}:${note.start}:${note.duration}:${note.velocity}`}
              note={note}
              trackName={track.name}
              position={index + 1}
              tuningContext={tuningContext}
              onApply={(next) => updateNote(note.id, next)}
              onDelete={() => deleteNote(note.id)}
            />
          ))}
        </div>
        <button id={`add-note-${track.id}`} className="quiet-button full-width add-note-button" onClick={addNote} aria-label={`Add note to ${track.name}`}><Plus weight="bold" /> Add note</button>
      </div>
    </details>
  );
}

type NoteDraft = { pitch: string; start: string; duration: string; velocity: string };
type NoteDraftField = keyof NoteDraft;

function NoteEditorRow({ note, trackName, position, tuningContext, onApply, onDelete }: {
  note: TimedNote;
  trackName: string;
  position: number;
  tuningContext: TuningContext;
  onApply: (note: TimedNote) => void;
  onDelete: () => void;
}) {
  const initialDraft = (): NoteDraft => ({
    pitch: note.note,
    start: String(note.start),
    duration: String(note.duration),
    velocity: String(note.velocity),
  });
  const [draft, setDraft] = useState<NoteDraft>(initialDraft);
  const [validation, setValidation] = useState<{ field: NoteDraftField; message: string } | null>(null);
  const errorId = `note-error-${note.id}`;

  const updateDraft = (field: NoteDraftField, value: string) => {
    setDraft((current) => ({ ...current, [field]: value }));
    if (validation?.field === field) setValidation(null);
  };

  const validate = (): TimedNote | null => {
    const normalizedPitch = `${draft.pitch.trim().charAt(0).toUpperCase()}${draft.pitch.trim().slice(1)}`;
    const parsedPitch = parseTuningNote(normalizedPitch);
    if (!parsedPitch) {
      setValidation({ field: "pitch", message: "Enter a pitch from octave -1 to 9, such as C4, Bb3, C^4, or D𝄳5." });
      return null;
    }
    if (!getNoteTuning(normalizedPitch, tuningContext)) {
      setValidation({
        field: "pitch",
        message: parsedPitch.hasQuarterTone
          ? "Quarter-tone pitches require the project temperament to be 24-TET."
          : "This pitch is unavailable in the current tuning context.",
      });
      return null;
    }

    const start = Number(draft.start);
    if (!draft.start.trim() || !Number.isFinite(start) || start < 0 || start > 1_000_000) {
      setValidation({ field: "start", message: "Start must be a non-negative beat value." });
      return null;
    }

    const duration = Number(draft.duration);
    if (!draft.duration.trim() || !Number.isFinite(duration) || duration < 0.0625 || duration > 256) {
      setValidation({ field: "duration", message: "Duration must be between 0.0625 and 256 beats." });
      return null;
    }

    const velocity = Number(draft.velocity);
    if (!draft.velocity.trim() || !Number.isFinite(velocity) || velocity < 0 || velocity > 1) {
      setValidation({ field: "velocity", message: "Velocity must be between 0 and 1." });
      return null;
    }

    setValidation(null);
    return { ...note, note: normalizedPitch, start, duration, velocity };
  };

  const apply = () => {
    const next = validate();
    if (next && (
      next.note !== note.note
      || next.start !== note.start
      || next.duration !== note.duration
      || next.velocity !== note.velocity
    )) onApply(next);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    apply();
  };

  const leaveRow = (event: FocusEvent<HTMLFormElement>) => {
    const nextTarget = event.relatedTarget;
    if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) apply();
  };

  const resetOnEscape = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    setDraft(initialDraft());
    setValidation(null);
  };

  const fieldProps = (field: NoteDraftField) => ({
    "aria-invalid": validation?.field === field || undefined,
    "aria-describedby": validation?.field === field ? errorId : undefined,
  });

  return (
    <form className="note-editor-row" aria-label={`${trackName} note ${position}`} onSubmit={submit} onBlur={leaveRow} onKeyDown={resetOnEscape} noValidate>
      <div className="note-editor-fields">
        <label><span>Pitch</span><input id={`note-pitch-${note.id}`} value={draft.pitch} onChange={(event) => updateDraft("pitch", event.target.value)} aria-label={`${trackName} note ${position} pitch`} {...fieldProps("pitch")} /></label>
        <label><span>Start</span><input type="number" min="0" step="0.25" value={draft.start} onChange={(event) => updateDraft("start", event.target.value)} aria-label={`${trackName} note ${position} start beat`} {...fieldProps("start")} /></label>
        <label><span>Duration</span><input type="number" min="0.0625" max="256" step="0.25" value={draft.duration} onChange={(event) => updateDraft("duration", event.target.value)} aria-label={`${trackName} note ${position} duration in beats`} {...fieldProps("duration")} /></label>
        <label><span>Velocity</span><input type="number" min="0" max="1" step="0.01" value={draft.velocity} onChange={(event) => updateDraft("velocity", event.target.value)} aria-label={`${trackName} note ${position} velocity`} {...fieldProps("velocity")} /></label>
      </div>
      <div className="note-editor-actions">
        <button type="submit" className="small-primary-button" aria-label={`Apply changes to ${trackName} note ${position}`}>Apply</button>
        <button type="button" className="icon-button small danger" onClick={onDelete} aria-label={`Delete ${trackName} note ${position}`} title="Delete note; Undo is available"><Trash weight="bold" /></button>
      </div>
      {validation && <p id={errorId} className="note-editor-error" role="alert">{validation.message}</p>}
    </form>
  );
}
