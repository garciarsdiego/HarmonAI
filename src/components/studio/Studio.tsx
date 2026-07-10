"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle, WarningCircle, X } from "@phosphor-icons/react";
import { Midi } from "@tonaljs/tonal";
import { audioEngine } from "@/lib/audio/engine";
import { micRecorder } from "@/lib/audio/mic-recorder";
import { midiInput } from "@/lib/audio/midi-input";
import { saveRecordingBlob } from "@/lib/audio/recording-store";
import { makeChord } from "@/lib/music/catalog";
import { contextAtBeat } from "@/lib/music/regions";
import { analyzeChord, generateLocalSuggestions, getRelatedKeys } from "@/lib/music/theory";
import { generateVoiceLeading, generateVoiceTracks, type VoiceLeadingResult } from "@/lib/music/voice-leading";
import { createId, type ChordEvent, type HarmonicSuggestion } from "@/lib/music/types";
import { useStudioBoot } from "@/hooks/useStudioBoot";
import { useStudioShortcuts } from "@/hooks/useStudioShortcuts";
import { useStudioStore } from "@/store/useStudioStore";
import { CommandPalette } from "./CommandPalette";
import { ContextBar } from "./ContextBar";
import { ExportDialog, type ExportFormat } from "./ExportDialog";
import { Inspector } from "./Inspector";
import { LeftRail } from "./LeftRail";
import { LibraryDrawer } from "./LibraryDrawer";
import { ProjectBar } from "./ProjectBar";
import { RecordingTray } from "./RecordingTray";
import { SettingsDialog } from "./SettingsDialog";
import { ShareDialog } from "./ShareDialog";
import { Timeline } from "./Timeline";
import { Transport } from "./Transport";
import { VisualizerWorkspace } from "./VisualizerWorkspace";

type Dialog = "share" | "export" | "settings" | null;

interface ToastState {
  kind: "success" | "error";
  message: string;
}

const safeFileName = (name: string) => name.trim().replace(/[^a-z0-9-_]+/gi, "-").replace(/^-|-$/g, "") || "harmonai-project";

export function Studio() {
  const { hydrated, online } = useStudioBoot();
  const project = useStudioStore((state) => state.project);
  const audio = useStudioStore((state) => state.audio);
  const view = useStudioStore((state) => state.view);
  const isPlaying = useStudioStore((state) => state.isPlaying);
  const playhead = useStudioStore((state) => state.playhead);
  const suggestions = useStudioStore((state) => state.suggestions);
  const setPlayback = useStudioStore((state) => state.setPlayback);
  const setPlayhead = useStudioStore((state) => state.setPlayhead);
  const setAudioReady = useStudioStore((state) => state.setAudioReady);
  const setRecording = useStudioStore((state) => state.setRecording);
  const recordingUrl = useStudioStore((state) => state.recordingUrl);
  const addRecordingClip = useStudioStore((state) => state.addRecordingClip);
  const selectChord = useStudioStore((state) => state.selectChord);
  const addChord = useStudioStore((state) => state.addChord);
  const setTracks = useStudioStore((state) => state.setTracks);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [exportBusy, setExportBusy] = useState<ExportFormat | null>(null);
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [midiConnected, setMidiConnected] = useState(false);
  const [exploredSymbol, setExploredSymbol] = useState<string | null>(null);
  const [voiceReport, setVoiceReport] = useState<VoiceLeadingResult | null>(null);
  const lastTimelineSelection = useRef(project.selectedChordId);
  const midiSustainChannels = useRef(new Set<number>());
  const midiDeferredReleases = useRef(new Map<number, Set<number>>());
  const midiPitchBends = useRef(new Map<number, number>());
  const exportAbort = useRef<AbortController | null>(null);
  const activeProjectId = useRef(project.id);
  const playbackStructure = useMemo(() => JSON.stringify({
    chords: project.chords.map(({ symbol, beats, velocity, inversion, voicing }) => ({ symbol, beats, velocity, inversion, voicing })),
    tracks: project.tracks.map((track) => ({
      role: track.role,
      instrument: track.instrument,
      muted: track.muted,
      solo: track.solo,
      visible: track.visible,
      notes: track.notes.map(({ note, start, duration, velocity }) => ({ note, start, duration, velocity })),
    })),
    context: {
      tonic: project.context.tonic,
      temperament: project.context.temperament,
      concertPitch: project.context.concertPitch,
      meter: project.context.meter,
      swing: project.context.swing,
    },
    loop: project.loop,
    keyChanges: project.keyChanges,
    harmonyPattern: audio.harmonyPattern,
    patternRate: audio.patternRate,
    quality: audio.quality,
    enabledChannels: Object.values(audio.channels).map((channel) => [channel.instrument, channel.enabled]),
  }), [audio.channels, audio.harmonyPattern, audio.patternRate, audio.quality, project.chords, project.context.concertPitch, project.context.meter, project.context.swing, project.context.temperament, project.context.tonic, project.keyChanges, project.loop, project.tracks]);
  const activePlaybackStructure = useRef(playbackStructure);

  const resolvedContext = contextAtBeat(project, playhead);
  const displayContext = useMemo(
    () => resolvedContext.tonic === project.context.tonic && resolvedContext.mode === project.context.mode
      ? project.context
      : { ...project.context, tonic: resolvedContext.tonic, mode: resolvedContext.mode },
    [project.context, resolvedContext.mode, resolvedContext.tonic],
  );
  const displayProject = useMemo(
    () => displayContext === project.context ? project : { ...project, context: displayContext },
    [displayContext, project],
  );
  const selectedChordEvent = project.chords.find((chord) => chord.id === project.selectedChordId) ?? null;
  const analysis = useMemo(
    () => exploredSymbol || selectedChordEvent
      ? analyzeChord(exploredSymbol ?? selectedChordEvent!.symbol, displayContext)
      : null,
    [displayContext, exploredSymbol, selectedChordEvent],
  );
  const relatedKeys = useMemo(
    () => getRelatedKeys(displayContext).map((key) => ({
      label: `${key.relation.replaceAll("-", " ")} · ${key.mode.replaceAll("-", " ")}`,
      tonic: key.tonic,
      mode: key.mode,
    })),
    [displayContext],
  );
  const localSuggestions = useMemo(
    () => generateLocalSuggestions(displayProject, "continue", 5),
    [displayProject],
  );
  const displayedSuggestions: HarmonicSuggestion[] = suggestions.length ? suggestions : localSuggestions;

  const notify = useCallback((message: string, kind: ToastState["kind"] = "success") => {
    setToast({ message, kind });
    window.setTimeout(() => setToast(null), 3600);
  }, []);

  // Exploring the tonal map is independent from editing the timeline. Moving
  // the timeline selection deliberately returns the inspector to that chord.
  useEffect(() => {
    if (lastTimelineSelection.current === project.selectedChordId) return;
    lastTimelineSelection.current = project.selectedChordId;
    setExploredSymbol(null);
  }, [project.selectedChordId]);

  useEffect(() => {
    void audioEngine.preload();
    audioEngine.setCallbacks({
      onPlayhead: setPlayhead,
      onStateChange: (state) => setPlayback(state === "playing"),
      onEnded: () => setPlayback(false),
      onError: (error) => notify(error.message, "error"),
    });
  }, [notify, setPlayback, setPlayhead]);

  useEffect(() => () => {
    audioEngine.stop(false);
    void midiInput.disconnect();
    void micRecorder.disarm().catch(() => undefined);
    exportAbort.current?.abort();
    if (useStudioStore.getState().recordingUrl) URL.revokeObjectURL(useStudioStore.getState().recordingUrl!);
  }, []);

  useEffect(() => {
    if (activeProjectId.current === project.id) return;
    activeProjectId.current = project.id;
    audioEngine.stop();
    void midiInput.disconnect();
    void micRecorder.disarm().catch(() => undefined);
    if (recordingUrl) URL.revokeObjectURL(recordingUrl);
    setRecording(false);
    setMidiConnected(false);
    setExploredSymbol(null);
    setVoiceReport(null);
  }, [project.id, recordingUrl, setRecording]);

  useEffect(() => {
    if (activePlaybackStructure.current === playbackStructure) return;
    activePlaybackStructure.current = playbackStructure;
    if (audioEngine.state === "playing" || audioEngine.state === "paused") audioEngine.stop();
  }, [playbackStructure]);

  useEffect(() => {
    audioEngine.setMasterVolume(audio.masterVolume);
  }, [audio.masterVolume]);

  useEffect(() => {
    audioEngine.setTempo(project.context.tempo, 0.08);
    if (!isPlaying) audioEngine.setQuality(audio.quality);
    audioEngine.updateMix(project, audio);
  }, [audio, isPlaying, project]);

  const enableAudio = useCallback(async () => {
    try {
      await audioEngine.initialize();
      audioEngine.setMasterVolume(audio.masterVolume);
      setAudioReady(true);
      notify("Audio is ready.");
      return true;
    } catch (error) {
      notify(error instanceof Error ? error.message : "Audio could not be enabled.", "error");
      return false;
    }
  }, [audio.masterVolume, notify, setAudioReady]);

  const play = useCallback(async () => {
    try {
      if (!audioEngine.initialized && !await enableAudio()) return;
      if (audioEngine.state === "paused") await audioEngine.resume();
      else await audioEngine.playProject(project, { audio, fromBeat: useStudioStore.getState().playhead });
    } catch (error) {
      notify(error instanceof Error ? error.message : "Playback could not start.", "error");
    }
  }, [audio, enableAudio, notify, project]);

  const pause = useCallback(() => audioEngine.pause(), []);

  const stop = useCallback(() => {
    audioEngine.stop();
    setPlayback(false);
    setPlayhead(0);
  }, [setPlayback, setPlayhead]);

  const previewChord = useCallback(async (symbol: string) => {
    try {
      if (!audioEngine.initialized) {
        await audioEngine.initialize();
        setAudioReady(true);
      }
      await audioEngine.previewChord(symbol, { project: displayProject, instrument: "piano" });
    } catch (error) {
      notify(error instanceof Error ? error.message : `Could not preview ${symbol}.`, "error");
    }
  }, [displayProject, notify, setAudioReady]);

  const previewNote = useCallback(async (note: string) => {
    try {
      if (!audioEngine.initialized) {
        await audioEngine.initialize();
        setAudioReady(true);
      }
      await audioEngine.previewNote(note, { project: displayProject, instrument: "piano" });
    } catch (error) {
      notify(error instanceof Error ? error.message : `Could not preview ${note}.`, "error");
    }
  }, [displayProject, notify, setAudioReady]);

  const previewSequence = useCallback(async (symbols: string[]) => {
    const chords: ChordEvent[] = symbols.map((symbol) => makeChord(symbol));
    try {
      await audioEngine.playProject({
        ...displayProject,
        chords,
        tracks: [],
        loop: { enabled: false, start: 0, end: chords.reduce((sum, chord) => sum + chord.beats, 0) },
      }, { audio: { ...audio, channels: { ...audio.channels, piano: { ...audio.channels.piano, enabled: true } } } });
      setAudioReady(true);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Preview could not start.", "error");
    }
  }, [audio, displayProject, notify, setAudioReady]);

  const handleSelectSymbol = useCallback((symbol: string) => {
    const found = project.chords.find((chord) => chord.symbol.toLowerCase() === symbol.toLowerCase());
    if (found) {
      setExploredSymbol(null);
      selectChord(found.id);
    } else {
      selectChord(null);
      setExploredSymbol(symbol);
      void previewChord(symbol);
    }
  }, [previewChord, project.chords, selectChord]);

  const handleExploreSymbol = useCallback((symbol: string) => {
    setExploredSymbol(symbol);
    void previewChord(symbol);
  }, [previewChord]);

  const insertNoteAtPlayhead = useCallback((note: string) => {
    const melody = project.tracks.find((track) => track.role === "melody") ?? project.tracks[0];
    const timedNote = {
      id: createId("note"),
      note,
      start: Math.round(useStudioStore.getState().playhead * 4) / 4,
      duration: 1,
      velocity: 0.78,
    };
    if (melody) {
      setTracks(project.tracks.map((track) => track.id === melody.id
        ? { ...track, notes: [...track.notes, timedNote].sort((left, right) => left.start - right.start) }
        : track));
    } else {
      setTracks([{
        id: createId("track"),
        name: "Melody",
        role: "melody",
        instrument: "voices",
        notes: [timedNote],
        volume: 0.8,
        pan: 0,
        muted: false,
        solo: false,
        visible: true,
        color: "blue",
        range: { min: "C3", max: "C6" },
      }]);
    }
    notify(`${note} added to the melody at the playhead.`);
  }, [notify, project.tracks, setTracks]);

  const insertChordAtPlayhead = useCallback((symbol: string) => {
    const beat = useStudioStore.getState().playhead;
    let cursor = 0;
    let insertionIndex = project.chords.length;
    for (let index = 0; index < project.chords.length; index += 1) {
      cursor += Math.max(0.0625, project.chords[index].beats);
      if (beat <= cursor) {
        insertionIndex = index + 1;
        break;
      }
    }
    addChord(symbol, insertionIndex);
    notify(`${symbol} inserted after the playhead position.`);
  }, [addChord, notify, project.chords]);

  const insertChordAfterSelected = useCallback((symbol: string) => {
    const current = useStudioStore.getState().project;
    const selectedIndex = current.chords.findIndex((chord) => chord.id === current.selectedChordId);
    if (selectedIndex >= 0) {
      addChord(symbol, selectedIndex + 1);
      notify(`${symbol} inserted after ${current.chords[selectedIndex].symbol}.`);
      return;
    }
    addChord(symbol);
    notify(`${symbol} appended to the timeline.`);
  }, [addChord, notify]);

  const generateVoices = useCallback(() => {
    const targets = project.tracks
      .filter((track) => track.role === "voice" || track.role === "bass")
      .sort((left, right) => {
        const center = (track: typeof left) => ((Midi.toMidi(track.range.min) ?? 0) + (Midi.toMidi(track.range.max) ?? 0)) / 2;
        return center(left) - center(right);
      });
    const report = generateVoiceLeading(project.chords, {
      voiceCount: targets.length,
      ranges: targets.map((track) => track.range),
      contextTonic: project.context.tonic,
      enharmonic: project.context.enharmonic,
      avoidParallelPerfects: true,
      maxLeap: 9,
    });
    const generated = generateVoiceTracks(project, {
      includeBass: true,
      avoidParallelPerfects: true,
      maxLeap: 9,
    });
    setTracks(generated);
    setVoiceReport(report);
    notify(`Voice leading generated · motion ${report.motionScore}/100 · ${report.violations.length} issue${report.violations.length === 1 ? "" : "s"}.`);
  }, [notify, project, setTracks]);

  const toggleRecord = useCallback(async () => {
    try {
      if (micRecorder.state === "recording" || micRecorder.state === "paused") {
        const recording = await micRecorder.stop();
        const id = createId("recording");
        await saveRecordingBlob(id, recording.blob);
        if (recordingUrl) URL.revokeObjectURL(recordingUrl);
        const url = micRecorder.createObjectUrl(recording);
        setRecording(false, url);
        addRecordingClip({
          id,
          name: `Take ${(project.recordings?.length ?? 0) + 1}`,
          blobKey: id,
          mimeType: recording.mimeType,
          durationMs: recording.durationMs,
          createdAt: new Date().toISOString(),
          startBeat: useStudioStore.getState().playhead,
        });
        notify(`Recording captured (${Math.max(1, Math.round(recording.durationMs / 1000))}s).`);
      } else {
        await micRecorder.start({ monitor: false, timesliceMs: 1_000 });
        setRecording(true);
        notify("Recording started. Headphones are recommended.");
      }
    } catch (error) {
      setRecording(false);
      notify(error instanceof Error ? error.message : "Microphone recording is unavailable.", "error");
    }
  }, [addRecordingClip, notify, project.recordings, recordingUrl, setRecording]);

  const connectMidi = useCallback(async () => {
    try {
      if (midiInput.isConnected) {
        const recorded = midiInput.stopRecording();
        const beatPerMs = project.context.tempo / 60_000;
        const quantize = (beat: number) => Math.max(0, Math.round(beat * 4) / 4);
        const capturedNotes = recorded.map((note) => ({
          id: createId("note"),
          note: Midi.midiToNoteName(note.note),
          start: quantize(note.startMs * beatPerMs),
          duration: Math.max(0.25, quantize(note.durationMs * beatPerMs)),
          velocity: note.velocity,
        }));
        if (capturedNotes.length > 0) {
          const melody = project.tracks.find((track) => track.role === "melody");
          if (melody) {
            setTracks(project.tracks.map((track) => track.id === melody.id
              ? { ...track, notes: [...track.notes, ...capturedNotes].sort((left, right) => left.start - right.start) }
              : track));
          } else {
            setTracks([...project.tracks, {
              id: createId("track"),
              name: "MIDI melody",
              role: "melody",
              instrument: "synth",
              notes: capturedNotes,
              volume: 0.76,
              pan: 0,
              muted: false,
              solo: false,
              visible: true,
              color: "blue",
              range: { min: "C2", max: "C7" },
            }]);
          }
        }
        await midiInput.disconnect();
        audioEngine.releaseInstrument("piano");
        midiSustainChannels.current.clear();
        midiDeferredReleases.current.clear();
        midiPitchBends.current.clear();
        setMidiConnected(false);
        notify(capturedNotes.length ? `MIDI take added (${capturedNotes.length} notes).` : "MIDI disconnected. No notes were captured.");
        return;
      }

      if (!audioEngine.initialized && !await enableAudio()) return;
      if (!audioEngine.initialized) throw new Error("Enable audio before connecting MIDI.");
      const devices = await midiInput.connect();
      midiInput.setCallbacks({
        onMessage: (message) => {
          if (message.type === "pitch-bend") {
            midiPitchBends.current.set(message.channel, (message.pitchBend ?? 0) * 2);
            return;
          }
          if (message.type === "control-change" && message.controller === 64) {
            if ((message.value ?? 0) >= 0.5) {
              midiSustainChannels.current.add(message.channel);
            } else {
              midiSustainChannels.current.delete(message.channel);
              const deferred = midiDeferredReleases.current.get(message.channel);
              for (const note of deferred ?? []) {
                void audioEngine.noteOff(note, {
                  project,
                  instrument: "piano",
                  pitchBendSemitones: midiPitchBends.current.get(message.channel) ?? 0,
                });
              }
              midiDeferredReleases.current.delete(message.channel);
            }
            return;
          }
          if (message.type === "control-change" && (message.controller === 120 || message.controller === 123)) {
            if (message.controller === 120) audioEngine.panicInstrument("piano");
            else audioEngine.releaseInstrument("piano");
            return;
          }
          if (message.type === "note-on" && message.note !== undefined) {
            void audioEngine.noteOn(message.note, {
              project,
              instrument: "piano",
              velocity: message.velocity,
              pitchBendSemitones: midiPitchBends.current.get(message.channel) ?? 0,
            });
          }
          if (message.type === "note-off" && message.note !== undefined) {
            if (midiSustainChannels.current.has(message.channel)) {
              const deferred = midiDeferredReleases.current.get(message.channel) ?? new Set<number>();
              deferred.add(message.note);
              midiDeferredReleases.current.set(message.channel, deferred);
            } else {
              void audioEngine.noteOff(message.note, {
                project,
                instrument: "piano",
                pitchBendSemitones: midiPitchBends.current.get(message.channel) ?? 0,
              });
            }
          }
        },
        onError: (error) => notify(error.message, "error"),
      });
      midiInput.startRecording();
      setMidiConnected(true);
      notify(devices.length ? `MIDI connected: ${devices.map((device) => device.name).join(", ")}` : "MIDI is ready. Connect a device to begin.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "MIDI input is unavailable.", "error");
    }
  }, [enableAudio, notify, project, setTracks]);

  const downloadJson = useCallback(() => {
    const portableProject = { ...project };
    delete portableProject.recordings;
    const blob = new Blob([JSON.stringify(portableProject, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${safeFileName(project.name)}.harmonic.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }, [project]);

  const exportProject = useCallback(async (format: ExportFormat) => {
    setExportBusy(format);
    setExportProgress(format === "wav" ? 0 : null);
    const controller = format === "wav" ? new AbortController() : null;
    exportAbort.current = controller;
    try {
      const exports = await import("@/lib/export/project-export");
      if (format === "json") exports.downloadProjectJson(project);
      if (format === "midi") exports.downloadMidi(project, audio);
       if (format === "musicxml") exports.downloadMusicXml(project);
       if (format === "archive") {
         const archive = await (await import("@/lib/project-archive")).serializeProjectArchive(project);
         exports.downloadExport(archive, `${safeFileName(project.name)}.harmonai.json`, "application/json;charset=utf-8");
       }
      if (format === "wav") await exports.downloadWav(project, { audio, quality: audio.quality, masterGain: audio.masterVolume, onProgress: setExportProgress, signal: controller?.signal });
      const capture = document.querySelector<HTMLElement>(".studio-canvas");
      if (format === "png" && capture) {
        const blob = await exports.exportElementPng(capture, { backgroundColor: "#f7f6f3", pixelRatio: 2, download: false });
        exports.downloadExport(blob, `${safeFileName(project.name)}.png`, "image/png");
      }
      if (format === "pdf") {
        const blob = await exports.exportProjectChordSheetPdf(project, { download: false });
        exports.downloadExport(blob, `${safeFileName(project.name)}.pdf`, "application/pdf");
      }
      notify(`${format.toUpperCase()} export is ready.`);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") notify("WAV export cancelled.");
      else notify(error instanceof Error ? error.message : `${format.toUpperCase()} export failed.`, "error");
    } finally {
      if (exportAbort.current === controller) exportAbort.current = null;
      setExportBusy(null);
      setExportProgress(null);
    }
  }, [audio, notify, project]);

  useStudioShortcuts({
    onPlayToggle: () => { if (isPlaying) pause(); else void play(); },
    onStop: stop,
    onRecord: () => void toggleRecord(),
  });

  if (!hydrated) {
    return <main className="studio-loading"><div><span className="studio-loading-mark">H</span><span>Loading your local studio…</span></div></main>;
  }

  return (
    <main className="studio-app" id="studio-capture">
      <ProjectBar online={online} onShare={() => setDialog("share")} onExport={() => setDialog("export")} onSettings={() => setDialog("settings")} />
      <ContextBar />
      <div className={`workspace ${view.inspectorCollapsed ? "inspector-is-collapsed" : ""}`}>
        <LeftRail onSettings={() => setDialog("settings")} />
        <LibraryDrawer onPreview={previewSequence} context={displayContext} />
        <div className="studio-canvas">
          <Timeline />
          <VisualizerWorkspace
            project={displayProject}
            analysis={analysis}
            suggestions={displayedSuggestions}
            onSelectSymbol={handleSelectSymbol}
            onExploreSymbol={handleExploreSymbol}
            onInsertSymbol={insertChordAtPlayhead}
            onPreviewChord={previewChord}
            onPreviewNote={previewNote}
            onInsertNote={insertNoteAtPlayhead}
          />
        </div>
        <Inspector
          analysis={analysis}
          relatedKeys={relatedKeys}
          localSuggestions={localSuggestions}
          onPreviewChords={previewSequence}
          onInsertChord={insertChordAfterSelected}
          onGenerateVoices={generateVoices}
          voiceReport={voiceReport}
        />
      </div>
      <RecordingTray />
      <Transport
        onPlay={() => void play()}
        onPause={pause}
        onStop={stop}
        onEnableAudio={() => void enableAudio()}
        onRecord={() => void toggleRecord()}
        onMidi={() => void connectMidi()}
        midiConnected={midiConnected}
      />

      {dialog === "share" && <ShareDialog onClose={() => setDialog(null)} onDownload={downloadJson} />}
      {dialog === "export" && <ExportDialog onClose={() => { exportAbort.current?.abort(); setDialog(null); }} onExport={(format) => void exportProject(format)} busy={exportBusy} progress={exportProgress} />}
      {dialog === "settings" && <SettingsDialog onClose={() => setDialog(null)} />}
      <CommandPalette onShare={() => setDialog("share")} onExport={() => setDialog("export")} />

      {toast && (
        <div className={`toast toast-${toast.kind}`} role={toast.kind === "error" ? "alert" : "status"}>
          {toast.kind === "success" ? <CheckCircle weight="fill" /> : <WarningCircle weight="fill" />}
          <span>{toast.message}</span>
          <button onClick={() => setToast(null)} aria-label="Dismiss notification"><X weight="bold" /></button>
        </div>
      )}
    </main>
  );
}
