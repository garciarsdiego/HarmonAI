export interface MicrophoneDevice {
  deviceId: string;
  groupId: string;
  label: string;
}

export interface MicrophoneRecorderOptions {
  deviceId?: string;
  echoCancellation?: boolean;
  noiseSuppression?: boolean;
  autoGainControl?: boolean;
  channelCount?: number;
  sampleRate?: number;
  monitor?: boolean;
  monitorGain?: number;
  audioBitsPerSecond?: number;
  timesliceMs?: number;
  mimeTypes?: string[];
}

export interface RecordedAudio {
  blob: Blob;
  mimeType: string;
  durationMs: number;
  startedAt: number;
  endedAt: number;
  sampleRate?: number;
  channels?: number;
}

export interface MicrophoneRecorderCallbacks {
  onStateChange?: (state: RecordingState) => void;
  onLevel?: (rms: number) => void;
  onError?: (error: Error) => void;
}

export type RecordingState = "idle" | "ready" | "recording" | "paused" | "stopping" | "disposed";

const DEFAULT_MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/ogg;codecs=opus",
  "audio/mp4;codecs=mp4a.40.2",
  "audio/mp4",
  "audio/webm",
];

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const pickSupportedMimeType = (
  mimeTypes = DEFAULT_MIME_TYPES,
  isSupported: (mimeType: string) => boolean = (mimeType) =>
    typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(mimeType),
) => mimeTypes.find((mimeType) => {
  try {
    return isSupported(mimeType);
  } catch {
    return false;
  }
}) ?? "";

export const extensionForMimeType = (mimeType: string) => {
  const normalized = mimeType.toLowerCase();
  if (normalized.includes("ogg")) return "ogg";
  if (normalized.includes("mp4")) return "m4a";
  if (normalized.includes("wav")) return "wav";
  if (normalized.includes("mpeg")) return "mp3";
  return "webm";
};

interface WebkitAudioWindow extends Window {
  webkitAudioContext?: typeof AudioContext;
}

interface RecorderErrorEvent extends Event {
  error?: DOMException;
}

const audioContextConstructor = () => {
  if (typeof window === "undefined") return null;
  return window.AudioContext ?? (window as WebkitAudioWindow).webkitAudioContext ?? null;
};

export class MicrophoneRecorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private audioContext: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private monitorNode: GainNode | null = null;
  private chunks: Blob[] = [];
  private callbacks: MicrophoneRecorderCallbacks = {};
  private levelListeners = new Set<(rms: number) => void>();
  private animationFrame: number | null = null;
  private startedAt = 0;
  private activeSegmentStartedAt = 0;
  private accumulatedDurationMs = 0;
  private options: MicrophoneRecorderOptions = {};
  private currentDeviceId: string | null = null;
  private pendingStop: {
    resolve: (recording: RecordedAudio) => void;
    reject: (error: Error) => void;
  } | null = null;
  private _state: RecordingState = "idle";

  get state() {
    return this._state;
  }

  get mediaStream() {
    return this.stream;
  }

  get mimeType() {
    return this.recorder?.mimeType ?? "";
  }

  static isSupported() {
    return typeof navigator !== "undefined"
      && Boolean(navigator.mediaDevices?.getUserMedia)
      && typeof MediaRecorder !== "undefined";
  }

  setCallbacks(callbacks: MicrophoneRecorderCallbacks) {
    this.callbacks = callbacks;
  }

  subscribeLevel(listener: (rms: number) => void) {
    this.levelListeners.add(listener);
    return () => this.levelListeners.delete(listener);
  }

  private setState(state: RecordingState) {
    this._state = state;
    this.callbacks.onStateChange?.(state);
  }

  private reportError(error: unknown) {
    const normalized = error instanceof Error ? error : new Error(String(error));
    this.callbacks.onError?.(normalized);
    return normalized;
  }

  async listDevices(): Promise<MicrophoneDevice[]> {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return [];
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((device) => device.kind === "audioinput")
      .map((device, index) => ({
        deviceId: device.deviceId,
        groupId: device.groupId,
        label: device.label || `Microphone ${index + 1}`,
      }));
  }

  private constraints(options: MicrophoneRecorderOptions): MediaStreamConstraints {
    const audio: MediaTrackConstraints = {
      echoCancellation: options.echoCancellation ?? false,
      noiseSuppression: options.noiseSuppression ?? false,
      autoGainControl: options.autoGainControl ?? false,
    };
    if (options.deviceId) audio.deviceId = { exact: options.deviceId };
    if (options.channelCount) audio.channelCount = { ideal: Math.max(1, options.channelCount) };
    if (options.sampleRate) audio.sampleRate = { ideal: Math.max(8_000, options.sampleRate) };
    return { video: false, audio };
  }

  async open(options: MicrophoneRecorderOptions = {}) {
    if (this._state === "disposed") throw new Error("This microphone recorder has been disposed.");
    if (!MicrophoneRecorder.isSupported()) {
      throw new Error("Microphone recording is unavailable. Use HTTPS and a browser with MediaRecorder support.");
    }
    if (this.recorder && this.recorder.state !== "inactive") {
      throw new Error("The input device cannot be changed while recording.");
    }
    const merged = { ...this.options, ...options };
    const requestedDevice = merged.deviceId ?? null;
    if (this.stream?.active && requestedDevice === this.currentDeviceId) {
      this.options = merged;
      this.setMonitoring(merged.monitor ?? false, merged.monitorGain);
      return this.stream;
    }

    this.closeStream();
    try {
      this.stream = await navigator.mediaDevices.getUserMedia(this.constraints(merged));
      this.currentDeviceId = requestedDevice;
      this.options = merged;
      await this.createMeterGraph(merged);
      this.setState("ready");
      return this.stream;
    } catch (error) {
      throw this.reportError(error);
    }
  }

  private async createMeterGraph(options: MicrophoneRecorderOptions) {
    const Context = audioContextConstructor();
    if (!Context || !this.stream) return;
    this.disconnectMeterGraph();
    this.audioContext ??= new Context({ latencyHint: "interactive" });
    if (this.audioContext.state === "suspended") await this.audioContext.resume();
    this.sourceNode = this.audioContext.createMediaStreamSource(this.stream);
    this.analyser = this.audioContext.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.72;
    this.monitorNode = this.audioContext.createGain();
    // A newly-created GainNode starts at 1. Set it before connecting to the
    // destination so monitoring can never leak a short full-volume burst.
    this.monitorNode.gain.value = 0;
    this.sourceNode.connect(this.analyser);
    this.analyser.connect(this.monitorNode);
    this.monitorNode.connect(this.audioContext.destination);
    this.setMonitoring(options.monitor ?? false, options.monitorGain);
    this.startLevelLoop();
  }

  setMonitoring(enabled: boolean, gain = this.options.monitorGain ?? 0.8) {
    this.options = { ...this.options, monitor: enabled, monitorGain: gain };
    if (!this.monitorNode || !this.audioContext) return;
    const target = enabled ? clamp(gain, 0, 1) : 0;
    this.monitorNode.gain.setTargetAtTime(target, this.audioContext.currentTime, 0.015);
  }

  private startLevelLoop() {
    if (this.animationFrame !== null || !this.analyser || typeof requestAnimationFrame === "undefined") return;
    const samples = new Float32Array(this.analyser.fftSize);
    const update = () => {
      if (!this.analyser || this._state === "disposed") {
        this.animationFrame = null;
        return;
      }
      this.analyser.getFloatTimeDomainData(samples);
      let squareSum = 0;
      for (const sample of samples) squareSum += sample * sample;
      const rms = Math.sqrt(squareSum / samples.length);
      this.callbacks.onLevel?.(rms);
      for (const listener of this.levelListeners) listener(rms);
      this.animationFrame = requestAnimationFrame(update);
    };
    this.animationFrame = requestAnimationFrame(update);
  }

  async start(options: MicrophoneRecorderOptions = {}) {
    if (this._state === "recording" || this._state === "paused") {
      throw new Error("A microphone recording is already in progress.");
    }
    const stream = await this.open(options);
    const merged = { ...this.options, ...options };
    const mimeType = pickSupportedMimeType(merged.mimeTypes ?? DEFAULT_MIME_TYPES);
    const recorderOptions: MediaRecorderOptions = {};
    if (mimeType) recorderOptions.mimeType = mimeType;
    if (merged.audioBitsPerSecond) recorderOptions.audioBitsPerSecond = merged.audioBitsPerSecond;

    try {
      this.chunks = [];
      const recorder = new MediaRecorder(stream, recorderOptions);
      this.recorder = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) this.chunks.push(event.data);
      };
      recorder.onerror = (event) => {
        const recorderError = (event as RecorderErrorEvent).error ?? new DOMException("MediaRecorder failed.");
        const error = this.reportError(recorderError);
        this.pendingStop?.reject(error);
        this.pendingStop = null;
        this.chunks = [];
        this.recorder = null;
        this.closeStream();
        void this.audioContext?.suspend().catch(() => undefined);
        this.setState("ready");
      };
      recorder.onstop = () => this.finishRecording();
      this.startedAt = now();
      this.activeSegmentStartedAt = this.startedAt;
      this.accumulatedDurationMs = 0;
      recorder.start(merged.timesliceMs && merged.timesliceMs > 0 ? merged.timesliceMs : 1_000);
      this.setState("recording");
    } catch (error) {
      throw this.reportError(error);
    }
  }

  pause() {
    if (!this.recorder || this.recorder.state !== "recording") return;
    this.accumulatedDurationMs += Math.max(0, now() - this.activeSegmentStartedAt);
    this.activeSegmentStartedAt = 0;
    this.recorder.pause();
    this.setState("paused");
  }

  resume() {
    if (!this.recorder || this.recorder.state !== "paused") return;
    this.recorder.resume();
    this.activeSegmentStartedAt = now();
    this.setState("recording");
  }

  stop(): Promise<RecordedAudio> {
    if (!this.recorder || this.recorder.state === "inactive") {
      return Promise.reject(new Error("No microphone recording is in progress."));
    }
    if (this.pendingStop) return Promise.reject(new Error("The microphone recording is already stopping."));
    this.setState("stopping");
    return new Promise<RecordedAudio>((resolve, reject) => {
      this.pendingStop = { resolve, reject };
      try {
        this.recorder!.stop();
      } catch (error) {
        this.pendingStop = null;
        this.setState("recording");
        reject(this.reportError(error));
      }
    });
  }

  private finishRecording() {
    if (!this.recorder) return;
    const endedAt = now();
    const activeDuration = this.activeSegmentStartedAt > 0
      ? Math.max(0, endedAt - this.activeSegmentStartedAt)
      : 0;
    const mimeType = this.recorder.mimeType || this.chunks[0]?.type || "audio/webm";
    const trackSettings = this.stream?.getAudioTracks()[0]?.getSettings();
    const recording: RecordedAudio = {
      blob: new Blob(this.chunks, { type: mimeType }),
      mimeType,
      durationMs: Math.max(0, this.accumulatedDurationMs + activeDuration),
      startedAt: this.startedAt,
      endedAt,
      sampleRate: trackSettings?.sampleRate,
      channels: trackSettings?.channelCount,
    };
    this.chunks = [];
    this.recorder = null;
    this.activeSegmentStartedAt = 0;
    this.accumulatedDurationMs = 0;
    const pending = this.pendingStop;
    this.pendingStop = null;
    this.closeStream();
    void this.audioContext?.suspend().catch(() => undefined);
    this.setState("ready");
    pending?.resolve(recording);
  }

  createObjectUrl(recording: RecordedAudio | Blob) {
    if (typeof URL === "undefined" || !URL.createObjectURL) throw new Error("Object URLs are unavailable in this environment.");
    return URL.createObjectURL(recording instanceof Blob ? recording : recording.blob);
  }

  private disconnectMeterGraph() {
    if (this.animationFrame !== null && typeof cancelAnimationFrame !== "undefined") {
      cancelAnimationFrame(this.animationFrame);
      this.animationFrame = null;
    }
    this.sourceNode?.disconnect();
    this.analyser?.disconnect();
    this.monitorNode?.disconnect();
    this.sourceNode = null;
    this.analyser = null;
    this.monitorNode = null;
  }

  private closeStream() {
    this.disconnectMeterGraph();
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = null;
    this.currentDeviceId = null;
  }

  /** Releases the input device while keeping the recorder reusable. */
  async disarm() {
    if (this.recorder && this.recorder.state !== "inactive") {
      throw new Error("Stop the current recording before disarming the microphone.");
    }
    this.closeStream();
    if (this.audioContext?.state === "running") await this.audioContext.suspend();
    if (this._state !== "disposed") this.setState("idle");
  }

  async dispose() {
    if (this._state === "disposed") return;
    if (this.recorder && this.recorder.state !== "inactive") {
      try {
        await this.stop();
      } catch {
        // Continue releasing the device even if MediaRecorder is already broken.
      }
    }
    this.closeStream();
    await this.audioContext?.close();
    this.audioContext = null;
    this.setState("disposed");
  }
}

export const micRecorder = new MicrophoneRecorder();
