/* HarmonAI deterministic WAV renderer. Keeping synthesis in a worker
 * prevents long exports from starving transport, pointer, and keyboard input. */

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const harmonicsForInstrument = (instrument, quality) => {
  const studio = quality === "studio";
  if (instrument === "bass") return studio ? [1, 0.46, 0.2, 0.08] : [1, 0.28, 0.1];
  if (instrument === "distorted-guitar") return studio ? [1, 0.78, 0.48, 0.3, 0.16, 0.08] : [1, 0.56, 0.28, 0.12];
  if (instrument.includes("guitar")) return studio ? [1, 0.54, 0.26, 0.12, 0.05] : [1, 0.36, 0.12];
  if (instrument === "voices") return studio ? [1, 0.26, 0.14, 0.08, 0.04] : [1, 0.16, 0.06];
  if (instrument === "pad") return studio ? [1, 0.32, 0.18, 0.09] : [1, 0.18, 0.08];
  if (instrument === "synth") return studio ? [1, 0.58, 0.38, 0.24, 0.12] : [1, 0.4, 0.2];
  return studio ? [1, 0.44, 0.2, 0.1, 0.04] : [1, 0.28, 0.1];
};

const envelopeAt = (position, duration, instrument) => {
  const attackSeconds = instrument === "pad" ? 0.35 : instrument === "voices" ? 0.14 : 0.008;
  const releaseSeconds = instrument === "pad" ? 0.7 : instrument === "voices" ? 0.45 : 0.16;
  const attack = Math.min(1, position / Math.max(0.001, Math.min(attackSeconds, duration * 0.35)));
  const remaining = duration - position;
  const release = Math.min(1, remaining / Math.max(0.001, Math.min(releaseSeconds, duration * 0.45)));
  const decay = instrument.includes("guitar") || instrument === "piano"
    ? Math.exp(-position / Math.max(0.18, duration * 0.72))
    : 1;
  return Math.max(0, Math.min(attack, release)) * decay;
};

const addSynthEventToChunk = (left, right, event, sampleRate, chunkStartFrame) => {
  const eventStartSample = Math.max(0, Math.floor(event.startSeconds * sampleRate));
  const durationSamples = Math.max(1, Math.floor(event.durationSeconds * sampleRate));
  const eventEndSample = eventStartSample + durationSamples;
  const chunkEndFrame = chunkStartFrame + left.length;
  const startSample = Math.max(eventStartSample, chunkStartFrame);
  const endSample = Math.min(eventEndSample, chunkEndFrame);
  if (endSample <= startSample) return;
  const pan = clamp(event.pan, -1, 1);
  const leftGain = Math.cos(((pan + 1) * Math.PI) / 4);
  const rightGain = Math.sin(((pan + 1) * Math.PI) / 4);
  const harmonics = harmonicsForInstrument(event.instrument, event.quality);
  const harmonicScale = 1 / harmonics.reduce((sum, value) => sum + Math.abs(value), 0);
  for (let sampleIndex = startSample; sampleIndex < endSample; sampleIndex += 1) {
    const position = (sampleIndex - eventStartSample) / sampleRate;
    const envelope = envelopeAt(position, event.durationSeconds, event.instrument);
    let sample = 0;
    for (let harmonic = 0; harmonic < harmonics.length; harmonic += 1) {
      if (event.frequency * (harmonic + 1) >= sampleRate * 0.45) continue;
      sample += harmonics[harmonic] * Math.sin(2 * Math.PI * event.frequency * (harmonic + 1) * position);
    }
    sample *= event.gain * envelope * harmonicScale;
    const localIndex = sampleIndex - chunkStartFrame;
    left[localIndex] += sample * leftGain;
    right[localIndex] += sample * rightGain;
  }
};

const createPcm16Wav = (frameCount, sampleRate) => {
  const channelCount = 2;
  const bytesPerSample = 2;
  const dataLength = frameCount * channelCount * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);
  const writeText = (offset, value) => {
    for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
  };
  writeText(0, "RIFF");
  view.setUint32(4, 36 + dataLength, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channelCount, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channelCount * bytesPerSample, true);
  view.setUint16(32, channelCount * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, dataLength, true);
  return { buffer, view };
};

self.onmessage = (event) => {
  if (event.data?.type !== "render") return;
  try {
    const { sampleRate, frameCount, events, masterGain, normalize } = event.data.payload;
    const chunkFrames = Math.max(1, Math.floor(sampleRate * 5));
    const chunkCount = Math.max(1, Math.ceil(frameCount / chunkFrames));
    const renderChunk = (chunkIndex) => {
      const startFrame = chunkIndex * chunkFrames;
      const length = Math.min(chunkFrames, frameCount - startFrame);
      const left = new Float32Array(length);
      const right = new Float32Array(length);
      for (const synthEvent of events) addSynthEventToChunk(left, right, synthEvent, sampleRate, startFrame);
      return { startFrame, left, right };
    };

    let peak = 0;
    if (normalize) {
      for (let chunk = 0; chunk < chunkCount; chunk += 1) {
        const { left, right } = renderChunk(chunk);
        for (let index = 0; index < left.length; index += 1) {
          peak = Math.max(peak, Math.abs(left[index] * masterGain), Math.abs(right[index] * masterGain));
        }
        self.postMessage({ type: "progress", progress: (chunk + 1) / chunkCount * 0.45 });
      }
    }

    const scale = normalize && peak > 0.96 ? 0.96 / peak : 1;
    const { buffer, view } = createPcm16Wav(frameCount, sampleRate);
    for (let chunk = 0; chunk < chunkCount; chunk += 1) {
      const { startFrame, left, right } = renderChunk(chunk);
      let offset = 44 + startFrame * 4;
      for (let index = 0; index < left.length; index += 1) {
        for (const sample of [left[index], right[index]]) {
          const bounded = clamp(sample * masterGain * scale, -1, 1);
          view.setInt16(offset, bounded < 0 ? bounded * 0x8000 : bounded * 0x7fff, true);
          offset += 2;
        }
      }
      const base = normalize ? 0.45 : 0;
      self.postMessage({ type: "progress", progress: base + (chunk + 1) / chunkCount * (0.96 - base) });
    }
    self.postMessage({ type: "complete", buffer }, [buffer]);
  } catch (error) {
    self.postMessage({ type: "error", error: error instanceof Error ? error.message : String(error) });
  }
};
