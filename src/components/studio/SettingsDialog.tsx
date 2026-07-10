"use client";

import { INSTRUMENTS, MODES, TONICS } from "@/lib/music/catalog";
import { createId, type EnharmonicPreference, type HarmonyPattern, type InstrumentId, type KeyChange, type ModeId, type TheoryDensity } from "@/lib/music/types";
import { useStudioStore } from "@/store/useStudioStore";
import { Modal } from "./Modal";

const EMPTY_KEY_CHANGES: readonly KeyChange[] = [];

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const context = useStudioStore((state) => state.project.context);
  const projectKeyChanges = useStudioStore((state) => state.project.keyChanges);
  const keyChanges = projectKeyChanges ?? EMPTY_KEY_CHANGES;
  const playhead = useStudioStore((state) => state.playhead);
  const commitProject = useStudioStore((state) => state.commitProject);
  const updateContext = useStudioStore((state) => state.updateContext);
  const audio = useStudioStore((state) => state.audio);
  const setAudio = useStudioStore((state) => state.setAudio);
  const updateChannel = (instrument: InstrumentId, patch: Partial<(typeof audio.channels)[InstrumentId]>) => setAudio({
    channels: {
      ...audio.channels,
      [instrument]: { ...audio.channels[instrument], ...patch },
    },
  });
  const updateKeyChange = (id: string, patch: Partial<KeyChange>) => commitProject((project) => ({
    ...project,
    keyChanges: (project.keyChanges ?? [])
      .map((change) => change.id === id ? { ...change, ...patch } : change)
      .sort((left, right) => left.beat - right.beat),
  }));

  return (
    <Modal title="Workspace settings" description="Notation, theory detail, playback, and local storage preferences." onClose={onClose} width="large">
      <div className="settings-grid">
        <section>
          <h3>Theory and notation</h3>
          <label className="form-field">
            <span>Enharmonic spelling</span>
            <select value={context.enharmonic} onChange={(event) => updateContext({ enharmonic: event.target.value as EnharmonicPreference })}>
              <option value="contextual">Contextual</option>
              <option value="sharps">Prefer sharps</option>
              <option value="flats">Prefer flats</option>
            </select>
          </label>
          <label className="form-field">
            <span>Theory density</span>
            <select value={context.theoryDensity} onChange={(event) => updateContext({ theoryDensity: event.target.value as TheoryDensity })}>
              <option value="essential">Essential</option>
              <option value="extended">Extended</option>
              <option value="full">Full</option>
            </select>
          </label>
          <label className="form-field">
            <span>Concert pitch (A4)</span>
            <input
              type="number"
              min={380}
              max={480}
              value={context.concertPitch}
              onChange={(event) => {
                const value = Number(event.target.value);
                if (Number.isFinite(value)) updateContext({ concertPitch: Math.max(380, Math.min(480, value)) });
              }}
            />
          </label>
        </section>
        <section>
          <h3>Playback</h3>
          <label className="form-field">
            <span>Audio quality</span>
            <select value={audio.quality} onChange={(event) => setAudio({ quality: event.target.value as "standard" | "studio" })}>
              <option value="standard">Standard · instant synths</option>
              <option value="studio">Studio · richer synthesis</option>
            </select>
          </label>
          <div className="settings-toggle-row">
            <label><input type="checkbox" checked={audio.metronome} onChange={(event) => setAudio({ metronome: event.target.checked })} /> Metronome during playback</label>
            <label><input type="checkbox" checked={audio.countIn} onChange={(event) => setAudio({ countIn: event.target.checked })} /> One-bar count-in</label>
          </div>
          <label className="form-field">
            <span>Master volume</span>
            <input type="range" min={0} max={1} step={0.01} value={audio.masterVolume} onChange={(event) => setAudio({ masterVolume: Number(event.target.value) })} />
          </label>
          <label className="form-field">
            <span>Swing</span>
            <input type="range" min={0} max={0.75} step={0.05} value={context.swing} onChange={(event) => updateContext({ swing: Number(event.target.value) })} />
          </label>
          <div className="two-field-grid">
            <label className="form-field">
              <span>Harmony pattern</span>
              <select value={audio.harmonyPattern ?? "block"} onChange={(event) => setAudio({ harmonyPattern: event.target.value as HarmonyPattern })}>
                <option value="block">Block chords</option>
                <option value="pulse">Rhythmic pulse</option>
                <option value="arpeggio-up">Arpeggio up</option>
                <option value="arpeggio-down">Arpeggio down</option>
                <option value="arpeggio-up-down">Arpeggio up/down</option>
              </select>
            </label>
            <label className="form-field">
              <span>Pattern rate</span>
              <select value={audio.patternRate ?? 0.5} onChange={(event) => setAudio({ patternRate: Number(event.target.value) })}>
                <option value={1}>Quarter notes</option>
                <option value={0.5}>Eighth notes</option>
                <option value={0.25}>Sixteenth notes</option>
              </select>
            </label>
          </div>
        </section>
      </div>
      <section className="channel-rack" aria-labelledby="channel-rack-title">
        <div className="channel-rack-heading">
          <h3 id="channel-rack-title">Harmony instrument layers</h3>
          <p>Enable layers and set their level and stereo position. Changes to level and pan are applied live.</p>
        </div>
        <div className="channel-rack-grid">
          {INSTRUMENTS.map((instrument) => {
            const channel = audio.channels[instrument.id];
            return (
              <article className={channel.enabled ? "channel-strip is-enabled" : "channel-strip"} key={instrument.id}>
                <label className="channel-enable">
                  <input type="checkbox" checked={channel.enabled} onChange={(event) => updateChannel(instrument.id, { enabled: event.target.checked })} />
                  <strong>{instrument.label}</strong>
                </label>
                <label><span>Volume</span><input type="range" min={0} max={1} step={0.01} value={channel.volume} onChange={(event) => updateChannel(instrument.id, { volume: Number(event.target.value) })} aria-label={`${instrument.label} volume`} /></label>
                <label><span>Pan</span><input type="range" min={-1} max={1} step={0.01} value={channel.pan} onChange={(event) => updateChannel(instrument.id, { pan: Number(event.target.value) })} aria-label={`${instrument.label} pan`} /></label>
              </article>
            );
          })}
        </div>
      </section>
      <section className="tonal-regions" aria-labelledby="tonal-regions-title">
        <div className="channel-rack-heading">
          <div><h3 id="tonal-regions-title">Tonal regions and modulations</h3><p>Markers change analysis and tuning from their beat onward without rewriting chord symbols.</p></div>
          <button
            className="quiet-button"
            onClick={() => commitProject((project) => ({
              ...project,
              keyChanges: [...(project.keyChanges ?? []), {
                id: createId("key"),
                beat: Math.round(playhead * 4) / 4,
                tonic: context.tonic,
                mode: context.mode,
              }].sort((left, right) => left.beat - right.beat),
            }))}
          >Add at beat {Math.round(playhead * 4) / 4}</button>
        </div>
        {!keyChanges.length && <p className="tonal-regions-empty">No modulation markers. The global key applies to the entire project.</p>}
        <div className="tonal-region-list">
          {[...keyChanges].sort((left, right) => left.beat - right.beat).map((change) => (
            <article className="tonal-region-row" key={change.id}>
              <label><span>Beat</span><input type="number" min={0} step={0.25} value={change.beat} onChange={(event) => updateKeyChange(change.id, { beat: Math.max(0, Number(event.target.value)) })} /></label>
              <label><span>Key</span><select value={change.tonic} onChange={(event) => updateKeyChange(change.id, { tonic: event.target.value })}>{TONICS.map((tonic) => <option key={tonic}>{tonic}</option>)}</select></label>
              <label><span>Mode</span><select value={change.mode} onChange={(event) => updateKeyChange(change.id, { mode: event.target.value as ModeId })}>{MODES.map((mode) => <option key={mode.id} value={mode.id}>{mode.label}</option>)}</select></label>
              <button className="quiet-button danger" onClick={() => commitProject((project) => ({ ...project, keyChanges: (project.keyChanges ?? []).filter((item) => item.id !== change.id) }))}>Remove</button>
            </article>
          ))}
        </div>
      </section>
      <div className="settings-disclosure">
        Projects are stored in this browser. Export a project file before clearing site data. The OpenAI key is only read by the server route.
      </div>
      <div className="modal-actions"><button className="primary-button" onClick={onClose}>Done</button></div>
    </Modal>
  );
}
