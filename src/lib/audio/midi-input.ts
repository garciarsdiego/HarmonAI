export type MidiMessageType =
  | "note-on"
  | "note-off"
  | "control-change"
  | "pitch-bend"
  | "poly-aftertouch"
  | "channel-aftertouch"
  | "program-change"
  | "clock"
  | "start"
  | "continue"
  | "stop"
  | "unknown";

export interface ParsedMidiMessage {
  type: MidiMessageType;
  channel: number;
  receivedTime: number;
  raw: Uint8Array;
  note?: number;
  noteName?: string;
  velocity?: number;
  controller?: number;
  value?: number;
  pitchBend?: number;
  program?: number;
  pressure?: number;
}

export interface MidiInputDevice {
  id: string;
  name: string;
  manufacturer: string;
  state: "connected" | "disconnected";
  connection: "open" | "closed" | "pending";
}

export interface RecordedMidiNote {
  note: number;
  channel: number;
  velocity: number;
  startMs: number;
  durationMs: number;
}

export interface MidiInputCallbacks {
  onMessage?: (message: ParsedMidiMessage) => void;
  onDevicesChange?: (devices: MidiInputDevice[]) => void;
  onError?: (error: Error) => void;
}

interface WebMidiMessageEventLike {
  data: Uint8Array | null;
  receivedTime: number;
}

interface WebMidiInputLike {
  id: string;
  name?: string | null;
  manufacturer?: string | null;
  state: "connected" | "disconnected";
  connection: "open" | "closed" | "pending";
  onmidimessage: ((event: WebMidiMessageEventLike) => void) | null;
  open?: () => Promise<unknown>;
  close?: () => Promise<unknown>;
}

interface WebMidiAccessLike {
  inputs: {
    values: () => IterableIterator<WebMidiInputLike>;
  };
  onstatechange: (() => void) | null;
}

interface WebMidiNavigator {
  requestMIDIAccess?: (options?: { sysex?: boolean; software?: boolean }) => Promise<WebMidiAccessLike>;
}

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

const normalized7Bit = (value: number) => Math.max(0, Math.min(127, value)) / 127;

const midiNoteName = (midi: number) => {
  const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  return `${names[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
};

/** Parses the three-byte channel messages most useful to the studio. */
export const parseMidiMessage = (
  input: ArrayLike<number>,
  receivedTime = now(),
): ParsedMidiMessage | null => {
  if (input.length === 0) return null;
  const raw = Uint8Array.from(input);
  const status = raw[0];
  const command = status & 0xf0;
  const channel = (status & 0x0f) + 1;
  const data1 = raw[1] ?? 0;
  const data2 = raw[2] ?? 0;

  if (status === 0xf8) return { type: "clock", channel: 0, receivedTime, raw };
  if (status === 0xfa) return { type: "start", channel: 0, receivedTime, raw };
  if (status === 0xfb) return { type: "continue", channel: 0, receivedTime, raw };
  if (status === 0xfc) return { type: "stop", channel: 0, receivedTime, raw };

  if (command === 0x90) {
    if (data2 === 0) {
      return { type: "note-off", channel, note: data1, noteName: midiNoteName(data1), velocity: 0, receivedTime, raw };
    }
    return { type: "note-on", channel, note: data1, noteName: midiNoteName(data1), velocity: normalized7Bit(data2), receivedTime, raw };
  }
  if (command === 0x80) {
    return { type: "note-off", channel, note: data1, noteName: midiNoteName(data1), velocity: normalized7Bit(data2), receivedTime, raw };
  }
  if (command === 0xb0) {
    return {
      type: "control-change",
      channel,
      controller: data1,
      value: normalized7Bit(data2),
      receivedTime,
      raw,
    };
  }
  if (command === 0xe0) {
    const rawBend = (data2 << 7) | data1;
    const pitchBend = rawBend === 8192 ? 0 : rawBend < 8192 ? (rawBend - 8192) / 8192 : (rawBend - 8192) / 8191;
    return { type: "pitch-bend", channel, pitchBend, receivedTime, raw };
  }
  if (command === 0xa0) {
    return {
      type: "poly-aftertouch",
      channel,
      note: data1,
      noteName: midiNoteName(data1),
      pressure: normalized7Bit(data2),
      receivedTime,
      raw,
    };
  }
  if (command === 0xd0) {
    return { type: "channel-aftertouch", channel, pressure: normalized7Bit(data1), receivedTime, raw };
  }
  if (command === 0xc0) {
    return { type: "program-change", channel, program: data1, receivedTime, raw };
  }
  return { type: "unknown", channel, receivedTime, raw };
};

const deviceFromInput = (input: WebMidiInputLike): MidiInputDevice => ({
  id: input.id,
  name: input.name?.trim() || "MIDI input",
  manufacturer: input.manufacturer?.trim() || "Unknown manufacturer",
  state: input.state,
  connection: input.connection,
});

interface ActiveRecordedNote {
  startMs: number;
  velocity: number;
}

export class MidiInputManager {
  private access: WebMidiAccessLike | null = null;
  private connected = false;
  private selectedInputId: string | null = null;
  private attachedInputs = new Map<string, WebMidiInputLike>();
  private listeners = new Set<(message: ParsedMidiMessage) => void>();
  private deviceListeners = new Set<(devices: MidiInputDevice[]) => void>();
  private callbacks: MidiInputCallbacks = {};
  private recordingStart: number | null = null;
  private activeRecordedNotes = new Map<string, ActiveRecordedNote[]>();
  private recordedNotes: RecordedMidiNote[] = [];
  private sustainChannels = new Set<number>();
  private deferredNoteOffs = new Map<string, ParsedMidiMessage[]>();

  static isSupported() {
    return typeof navigator !== "undefined"
      && typeof (navigator as unknown as WebMidiNavigator).requestMIDIAccess === "function";
  }

  get isConnected() {
    return this.connected;
  }

  get selectedDeviceId() {
    return this.selectedInputId;
  }

  get isRecording() {
    return this.recordingStart !== null;
  }

  setCallbacks(callbacks: MidiInputCallbacks) {
    this.callbacks = callbacks;
  }

  subscribe(listener: (message: ParsedMidiMessage) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  subscribeDevices(listener: (devices: MidiInputDevice[]) => void) {
    this.deviceListeners.add(listener);
    listener(this.getDevices());
    return () => this.deviceListeners.delete(listener);
  }

  getDevices() {
    if (!this.access) return [];
    return Array.from(this.access.inputs.values(), deviceFromInput);
  }

  private emitDevices() {
    const devices = this.getDevices();
    this.callbacks.onDevicesChange?.(devices);
    for (const listener of this.deviceListeners) listener(devices);
  }

  private reportError(error: unknown) {
    const normalized = error instanceof Error ? error : new Error(String(error));
    this.callbacks.onError?.(normalized);
  }

  async connect(inputId?: string | null) {
    if (!MidiInputManager.isSupported()) {
      throw new Error("Web MIDI is not supported by this browser. Use a Chromium-based desktop browser or the virtual keyboard.");
    }
    try {
      const midiNavigator = navigator as unknown as WebMidiNavigator;
      this.access ??= await midiNavigator.requestMIDIAccess!({ sysex: false, software: false });
      this.selectedInputId = inputId ?? null;
      this.connected = true;
      this.access.onstatechange = () => {
        void this.attachSelectedInputs();
        this.emitDevices();
      };
      await this.attachSelectedInputs();
      this.emitDevices();
      return this.getDevices();
    } catch (error) {
      this.reportError(error);
      throw error;
    }
  }

  async selectInput(inputId: string | null) {
    this.selectedInputId = inputId;
    if (this.connected) await this.attachSelectedInputs();
  }

  private async attachSelectedInputs() {
    const closing: Promise<unknown>[] = [];
    for (const input of this.attachedInputs.values()) {
      input.onmidimessage = null;
      if (input.close) closing.push(input.close());
    }
    this.attachedInputs.clear();
    await Promise.allSettled(closing);
    if (!this.access || !this.connected) return;

    for (const input of this.access.inputs.values()) {
      if (input.state !== "connected") continue;
      if (this.selectedInputId && input.id !== this.selectedInputId) continue;
      await input.open?.();
      input.onmidimessage = (event) => {
        if (!event.data) return;
        const parsed = parseMidiMessage(event.data, event.receivedTime);
        if (!parsed) return;
        this.captureRecordedMessage(parsed);
        this.callbacks.onMessage?.(parsed);
        for (const listener of this.listeners) listener(parsed);
      };
      this.attachedInputs.set(input.id, input);
    }
  }

  async disconnect() {
    this.connected = false;
    if (this.access) this.access.onstatechange = null;
    const closing: Promise<unknown>[] = [];
    for (const input of this.attachedInputs.values()) {
      input.onmidimessage = null;
      if (input.close) closing.push(input.close());
    }
    this.attachedInputs.clear();
    await Promise.allSettled(closing);
    this.stopRecording();
    this.sustainChannels.clear();
    this.deferredNoteOffs.clear();
    this.emitDevices();
  }

  startRecording(startTime = now()) {
    this.recordingStart = startTime;
    this.activeRecordedNotes.clear();
    this.recordedNotes = [];
    this.sustainChannels.clear();
    this.deferredNoteOffs.clear();
  }

  private captureRecordedMessage(message: ParsedMidiMessage) {
    if (this.recordingStart === null) return;
    if (message.type === "control-change" && message.controller === 64) {
      const sustainOn = (message.value ?? 0) >= 0.5;
      if (sustainOn) {
        this.sustainChannels.add(message.channel);
      } else {
        this.sustainChannels.delete(message.channel);
        for (const [key, deferred] of this.deferredNoteOffs) {
          if (!key.startsWith(`${message.channel}:`)) continue;
          for (const noteOff of deferred) this.finishRecordedNote(noteOff);
          this.deferredNoteOffs.delete(key);
        }
      }
      return;
    }
    if (message.type === "control-change" && (message.controller === 120 || message.controller === 123)) {
      for (const key of [...this.activeRecordedNotes.keys()]) {
        if (!key.startsWith(`${message.channel}:`)) continue;
        const note = Number(key.split(":")[1]);
        this.finishRecordedNote({
          type: "note-off",
          channel: message.channel,
          note,
          receivedTime: message.receivedTime,
          raw: message.raw,
        });
      }
      return;
    }
    if (message.note === undefined) return;
    const key = `${message.channel}:${message.note}`;
    if (message.type === "note-on") {
      const active = this.activeRecordedNotes.get(key) ?? [];
      active.push({
        startMs: Math.max(0, message.receivedTime - this.recordingStart),
        velocity: message.velocity ?? 1,
      });
      this.activeRecordedNotes.set(key, active);
      return;
    }
    if (message.type !== "note-off") return;
    if (this.sustainChannels.has(message.channel)) {
      const deferred = this.deferredNoteOffs.get(key) ?? [];
      deferred.push(message);
      this.deferredNoteOffs.set(key, deferred);
      return;
    }
    this.finishRecordedNote(message);
  }

  private finishRecordedNote(message: ParsedMidiMessage) {
    if (this.recordingStart === null || message.note === undefined) return;
    const key = `${message.channel}:${message.note}`;
    const active = this.activeRecordedNotes.get(key);
    const started = active?.shift();
    if (!started) return;
    if (active && active.length === 0) this.activeRecordedNotes.delete(key);
    this.recordedNotes.push({
      note: message.note,
      channel: message.channel,
      velocity: started.velocity,
      startMs: started.startMs,
      durationMs: Math.max(1, message.receivedTime - this.recordingStart - started.startMs),
    });
  }

  stopRecording(endTime = now()) {
    if (this.recordingStart === null) return [...this.recordedNotes];
    for (const [key, activeNotes] of this.activeRecordedNotes) {
      const [channelText, noteText] = key.split(":");
      for (const active of activeNotes) {
        this.recordedNotes.push({
          note: Number(noteText),
          channel: Number(channelText),
          velocity: active.velocity,
          startMs: active.startMs,
          durationMs: Math.max(1, endTime - this.recordingStart - active.startMs),
        });
      }
    }
    this.activeRecordedNotes.clear();
    this.sustainChannels.clear();
    this.deferredNoteOffs.clear();
    this.recordingStart = null;
    return [...this.recordedNotes].sort((left, right) => left.startMs - right.startMs);
  }
}

export const midiInput = new MidiInputManager();
