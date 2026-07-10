"use client";

import {
  Circle,
  Keyboard,
  Metronome,
  Microphone,
  Pause,
  Play,
  SkipBack,
  SpeakerHigh,
  Stop,
  Waveform,
} from "@phosphor-icons/react";
import { useStudioStore } from "@/store/useStudioStore";
import { quarterNotesToBarBeat } from "@/lib/music/meter";

export function Transport({ onPlay, onPause, onStop, onEnableAudio, onRecord, onMidi, midiConnected = false }: {
  onPlay: () => void;
  onPause: () => void;
  onStop: () => void;
  onEnableAudio: () => void;
  onRecord: () => void;
  onMidi: () => void;
  midiConnected?: boolean;
}) {
  const project = useStudioStore((state) => state.project);
  const isPlaying = useStudioStore((state) => state.isPlaying);
  const playhead = useStudioStore((state) => state.playhead);
  const audioReady = useStudioStore((state) => state.audioReady);
  const audio = useStudioStore((state) => state.audio);
  const setAudio = useStudioStore((state) => state.setAudio);
  const commitProject = useStudioStore((state) => state.commitProject);
  const isRecording = useStudioStore((state) => state.isRecording);
  const position = quarterNotesToBarBeat(playhead, project.context.meter);
  const projectDuration = Math.max(
    0.25,
    project.chords.reduce((sum, chord) => sum + Math.max(0, chord.beats), 0),
    ...project.tracks.flatMap((track) => track.notes.map((note) => note.start + note.duration)),
  );

  return (
    <footer className="transport-bar">
      {!audioReady ? (
        <button className="enable-audio-button" onClick={onEnableAudio}><Waveform weight="bold" /> Enable audio</button>
      ) : (
        <div className="transport-controls">
          <button className="icon-button" onClick={onStop} aria-label="Go to start"><SkipBack weight="fill" /></button>
          <button className="icon-button" onClick={onStop} aria-label="Stop"><Stop weight="fill" /></button>
          <button className="transport-play" onClick={isPlaying ? onPause : onPlay} aria-label={isPlaying ? "Pause" : "Play"} aria-keyshortcuts="Space">
            {isPlaying ? <Pause weight="fill" /> : <Play weight="fill" />}
          </button>
          <button className={`record-button ${isRecording ? "is-active" : ""}`} onClick={onRecord} aria-label={isRecording ? "Stop recording" : "Record microphone"} aria-pressed={isRecording} aria-keyshortcuts="R">
            <Circle weight="fill" />
          </button>
        </div>
      )}

      <div className="transport-position">
        <span>BAR</span>
        <strong>{position.bar}</strong>
        <span>BEAT</span>
        <strong>{position.beat}</strong>
      </div>

      <div className="transport-options">
        <button
          className={`transport-toggle ${project.loop.enabled ? "is-active" : ""}`}
          onClick={() => commitProject((current) => ({ ...current, loop: { ...current.loop, enabled: !current.loop.enabled } }))}
          title="Loop (L)"
          aria-label="Loop playback"
          aria-pressed={project.loop.enabled}
          aria-keyshortcuts="L"
        >
          <Waveform weight="bold" /> Loop
        </button>
        {project.loop.enabled && (
          <span className="loop-range" role="group" aria-label="Loop range in quarter-note beats">
            <label>From <input type="number" min={0} max={Math.max(0, projectDuration - 0.25)} step={0.25} value={project.loop.start} onChange={(event) => commitProject((current) => { const start = Math.min(projectDuration - 0.25, Math.max(0, Number(event.target.value))); return { ...current, loop: { ...current.loop, start, end: Math.min(projectDuration, Math.max(start + 0.25, current.loop.end)) } }; })} /></label>
            <label>To <input type="number" min={0.25} max={projectDuration} step={0.25} value={project.loop.end} onChange={(event) => commitProject((current) => ({ ...current, loop: { ...current.loop, end: Math.min(projectDuration, Math.max(current.loop.start + 0.25, Number(event.target.value))) } }))} /></label>
          </span>
        )}
        <button className={`transport-toggle ${audio.metronome ? "is-active" : ""}`} onClick={() => setAudio({ metronome: !audio.metronome })} title="Metronome (M)" aria-label="Metronome click" aria-pressed={audio.metronome} aria-keyshortcuts="M">
          <Metronome weight="bold" /> Click
        </button>
        <button className={`transport-toggle ${midiConnected ? "is-active" : ""}`} onClick={onMidi} title={midiConnected ? "Disconnect MIDI and add the captured take" : "Connect MIDI input and record a take"} aria-label={midiConnected ? "Disconnect MIDI and add captured take" : "Connect MIDI input and start capture"} aria-pressed={midiConnected}><Keyboard weight="bold" /> MIDI</button>
        <button className={`transport-toggle ${isRecording ? "is-active" : ""}`} onClick={onRecord} title="Microphone input" aria-label={isRecording ? "Stop microphone recording" : "Start microphone recording"} aria-pressed={isRecording}><Microphone weight="bold" /> Mic</button>
        <label className="master-volume">
          <SpeakerHigh weight="bold" />
          <input type="range" min={0} max={1} step={0.01} value={audio.masterVolume} onChange={(event) => setAudio({ masterVolume: Number(event.target.value) })} aria-label="Master volume" />
        </label>
        <select value={audio.quality} onChange={(event) => setAudio({ quality: event.target.value as "standard" | "studio" })} aria-label="Audio quality">
          <option value="standard">Standard</option>
          <option value="studio">Studio</option>
        </select>
      </div>
    </footer>
  );
}
