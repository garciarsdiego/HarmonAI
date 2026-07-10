"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { createDefaultProject, DEFAULT_AUDIO_SETTINGS, makeChord } from "@/lib/music/catalog";
import { normalizeMusicalContext, validateStudioProject } from "@/lib/project-schema";
import type {
  AudioSettings,
  ChordEvent,
  HarmonicSuggestion,
  MusicalContext,
  RecordingClip,
  StudioProject,
  ViewSettings,
  VoiceTrack,
} from "@/lib/music/types";
import { createId } from "@/lib/music/types";
import { studioStateStorage } from "@/lib/storage/studio-state-storage";

const DEFAULT_VIEW: ViewSettings = {
  activeVisualizer: "circle",
  splitVisualizer: null,
  inspectorTab: "inspect",
  libraryOpen: false,
  inspectorCollapsed: false,
  commandPaletteOpen: false,
  fretboardCapo: 0,
  fretboardTuning: "E2 A2 D3 G3 B3 E4",
};

type ProjectUpdater = (project: StudioProject) => StudioProject;
type ComparisonSlot = "a" | "b";
type LibraryTab = "progressions" | "projects" | "history";

const PERSISTENCE_VERSION = 2;

interface StudioState {
  project: StudioProject;
  projects: StudioProject[];
  past: StudioProject[];
  future: StudioProject[];
  comparisonSlots: Record<ComparisonSlot, StudioProject | null>;
  activeComparison: ComparisonSlot | null;
  audio: AudioSettings;
  view: ViewSettings;
  libraryTab: LibraryTab;
  favoriteProgressions: string[];
  lastDeletedProject: StudioProject | null;
  isPlaying: boolean;
  playhead: number;
  audioReady: boolean;
  suggestions: HarmonicSuggestion[];
  suggestionsLoading: boolean;
  suggestionsError: string | null;
  autoSuggestions: boolean;
  isRecording: boolean;
  recordingUrl: string | null;
  commitProject: (updater: ProjectUpdater) => void;
  updateContext: (patch: Partial<MusicalContext>) => void;
  renameProject: (name: string) => void;
  newProject: () => void;
  saveProject: () => void;
  duplicateProject: (id?: string) => void;
  loadProject: (id: string) => void;
  deleteProject: (id: string) => void;
  restoreDeletedProject: () => void;
  importProject: (project: StudioProject, options?: { includeRecordings?: boolean }) => void;
  captureComparison: (slot: ComparisonSlot) => void;
  activateComparison: (slot: ComparisonSlot) => void;
  clearComparisons: () => void;
  restoreHistory: (index: number) => void;
  addChord: (symbol?: string, atIndex?: number) => void;
  addChordSequence: (symbols: string[], replace?: boolean) => void;
  updateChord: (id: string, patch: Partial<ChordEvent>) => void;
  removeChord: (id: string) => void;
  duplicateChord: (id: string) => void;
  moveChord: (from: number, to: number) => void;
  selectChord: (id: string | null) => void;
  setTracks: (tracks: VoiceTrack[]) => void;
  addVoiceTrack: (track?: Partial<VoiceTrack>) => void;
  updateTrack: (id: string, patch: Partial<VoiceTrack>) => void;
  removeTrack: (id: string) => void;
  addRecordingClip: (clip: RecordingClip) => void;
  removeRecordingClip: (id: string) => void;
  setAudio: (patch: Partial<AudioSettings>) => void;
  setView: (patch: Partial<ViewSettings>) => void;
  setLibraryTab: (tab: LibraryTab) => void;
  toggleFavoriteProgression: (id: string) => void;
  setPlayback: (playing: boolean) => void;
  setPlayhead: (beat: number) => void;
  setAudioReady: (ready: boolean) => void;
  setSuggestions: (suggestions: HarmonicSuggestion[]) => void;
  setSuggestionsLoading: (loading: boolean) => void;
  setSuggestionsError: (error: string | null) => void;
  setAutoSuggestions: (enabled: boolean) => void;
  setRecording: (recording: boolean, url?: string | null) => void;
  undo: () => void;
  redo: () => void;
}

const stamp = (project: StudioProject): StudioProject => ({ ...project, updatedAt: new Date().toISOString() });

const snapshot = (project: StudioProject) =>
  typeof structuredClone === "function"
    ? structuredClone(project)
    : JSON.parse(JSON.stringify(project)) as StudioProject;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const clamp = (value: unknown, fallback: number, minimum: number, maximum: number) =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(maximum, Math.max(minimum, value)) : fallback;

/** Repairs browser-persisted state before it reaches client components. */
const migratePersistedStudioState = (persisted: unknown) => {
  const source = isRecord(persisted) ? persisted : {};
  const validatedProject = validateStudioProject(source.project);
  const project = validatedProject.success ? validatedProject.data as StudioProject : createDefaultProject();
  const projects = Array.isArray(source.projects)
    ? source.projects
      .map((candidate) => validateStudioProject(candidate))
      .filter((candidate): candidate is ReturnType<typeof validateStudioProject> & { success: true } => candidate.success)
      .map((candidate) => candidate.data as StudioProject)
      .slice(0, 30)
    : [];
  const rawAudio = isRecord(source.audio) ? source.audio : {};
  const rawChannels = isRecord(rawAudio.channels) ? rawAudio.channels : {};
  const channels = Object.fromEntries(Object.entries(DEFAULT_AUDIO_SETTINGS.channels).map(([instrument, fallback]) => {
    const candidate = isRecord(rawChannels[instrument]) ? rawChannels[instrument] : {};
    return [instrument, {
      ...fallback,
      enabled: typeof candidate.enabled === "boolean" ? candidate.enabled : fallback.enabled,
      volume: clamp(candidate.volume, fallback.volume, 0, 1),
      pan: clamp(candidate.pan, fallback.pan, -1, 1),
    }];
  })) as AudioSettings["channels"];
  const audio: AudioSettings = {
    ...DEFAULT_AUDIO_SETTINGS,
    quality: rawAudio.quality === "studio" ? "studio" : "standard",
    masterVolume: clamp(rawAudio.masterVolume, DEFAULT_AUDIO_SETTINGS.masterVolume, 0, 1),
    metronome: typeof rawAudio.metronome === "boolean" ? rawAudio.metronome : DEFAULT_AUDIO_SETTINGS.metronome,
    countIn: typeof rawAudio.countIn === "boolean" ? rawAudio.countIn : DEFAULT_AUDIO_SETTINGS.countIn,
    harmonyPattern: ["block", "pulse", "arpeggio-up", "arpeggio-down", "arpeggio-up-down"].includes(String(rawAudio.harmonyPattern))
      ? rawAudio.harmonyPattern as AudioSettings["harmonyPattern"]
      : DEFAULT_AUDIO_SETTINGS.harmonyPattern,
    patternRate: clamp(rawAudio.patternRate, DEFAULT_AUDIO_SETTINGS.patternRate, 0.125, 4),
    channels,
  };
  return { project, projects, audio };
};

export const useStudioStore = create<StudioState>()(
  persist(
    (set, get) => ({
      project: createDefaultProject(),
      projects: [],
      past: [],
      future: [],
      comparisonSlots: { a: null, b: null },
      activeComparison: null,
      audio: DEFAULT_AUDIO_SETTINGS,
      view: DEFAULT_VIEW,
      libraryTab: "progressions",
      favoriteProgressions: [],
      lastDeletedProject: null,
      isPlaying: false,
      playhead: 0,
      audioReady: false,
      suggestions: [],
      suggestionsLoading: false,
      suggestionsError: null,
      autoSuggestions: false,
      isRecording: false,
      recordingUrl: null,

      commitProject: (updater) => {
        const current = get().project;
        const candidate = updater(snapshot(current));
        const validated = validateStudioProject(candidate);
        // Store actions are a domain boundary too: UI attributes can be
        // bypassed by hydration, pasted values, and programmatic callers.
        if (!validated.success) return;
        const next = stamp(validated.data as StudioProject);
        set((state) => ({
          project: next,
          past: [...state.past.slice(-49), snapshot(current)],
          future: [],
          activeComparison: null,
        }));
      },

      updateContext: (patch) => get().commitProject((project) => ({
        ...project,
        context: normalizeMusicalContext(project.context, patch),
      })),

      renameProject: (name) => get().commitProject((project) => ({ ...project, name: name.trim() || "Untitled harmony" })),

      newProject: () => set({
        project: createDefaultProject(),
        past: [],
        future: [],
        suggestions: [],
        suggestionsError: null,
        playhead: 0,
        isPlaying: false,
        isRecording: false,
        recordingUrl: null,
        comparisonSlots: { a: null, b: null },
        activeComparison: null,
      }),

      saveProject: () => {
        const project = stamp(get().project);
        set((state) => ({
          project,
          projects: [project, ...state.projects.filter((saved) => saved.id !== project.id)].slice(0, 30),
        }));
      },

      duplicateProject: (id) => {
        const source = id ? get().projects.find((project) => project.id === id) : get().project;
        if (!source) return;
        const current = snapshot(source);
        const now = new Date().toISOString();
        const duplicate = {
          ...current,
          id: createId("project"),
          sourceProjectId: current.sourceProjectId ?? current.id,
          name: `${current.name} copy`,
          createdAt: now,
          updatedAt: now,
        };
        set((state) => ({
          project: duplicate,
          projects: [duplicate, ...state.projects.filter((saved) => saved.id !== duplicate.id)].slice(0, 30),
          past: [],
          future: [],
          comparisonSlots: { a: null, b: null },
          activeComparison: null,
        }));
      },

      loadProject: (id) => {
        const found = get().projects.find((project) => project.id === id);
        const validated = found && validateStudioProject(found);
        if (validated && validated.success) {
          set({
            project: snapshot(validated.data as StudioProject),
            past: [],
            future: [],
            suggestions: [],
            suggestionsLoading: false,
            suggestionsError: null,
            playhead: 0,
            isPlaying: false,
            comparisonSlots: { a: null, b: null },
            activeComparison: null,
          });
        }
      },

      deleteProject: (id) => set((state) => ({
        projects: state.projects.filter((project) => project.id !== id),
        lastDeletedProject: state.projects.find((project) => project.id === id) ?? null,
      })),

      restoreDeletedProject: () => set((state) => state.lastDeletedProject ? ({
        projects: [state.lastDeletedProject, ...state.projects.filter((project) => project.id !== state.lastDeletedProject?.id)].slice(0, 30),
        lastDeletedProject: null,
      }) : state),

      importProject: (project, options = {}) => {
        const validated = validateStudioProject(project);
        if (!validated.success) return;
        const portable = { ...validated.data, recordings: options.includeRecordings ? validated.data.recordings : undefined };
        const now = new Date().toISOString();
        const imported: StudioProject = {
          ...portable,
          id: createId("project"),
          sourceProjectId: portable.sourceProjectId ?? portable.id,
          createdAt: now,
          updatedAt: now,
        } as StudioProject;
        set((state) => ({
          project: imported,
          projects: [imported, ...state.projects.filter((item) => item.id !== imported.id)].slice(0, 30),
          past: [],
          future: [],
          suggestions: [],
          suggestionsError: null,
          playhead: 0,
          isPlaying: false,
          isRecording: false,
          recordingUrl: null,
          comparisonSlots: { a: null, b: null },
          activeComparison: null,
        }));
      },

      captureComparison: (slot) => set((state) => ({
        comparisonSlots: { ...state.comparisonSlots, [slot]: snapshot(state.project) },
        activeComparison: slot,
      })),

      activateComparison: (slot) => {
        const comparison = get().comparisonSlots[slot];
        if (!comparison) return;
        const current = get().project;
        set((state) => ({
          project: stamp(snapshot(comparison)),
          past: [...state.past.slice(-49), snapshot(current)],
          future: [],
          activeComparison: slot,
          playhead: 0,
          isPlaying: false,
        }));
      },

      clearComparisons: () => set({ comparisonSlots: { a: null, b: null }, activeComparison: null }),

      restoreHistory: (index) => {
        const { past, project } = get();
        const historical = past[index];
        if (!historical) return;
        set({
          project: stamp(snapshot(historical)),
          past: [...past, snapshot(project)].slice(-50),
          future: [],
          activeComparison: null,
          playhead: 0,
          isPlaying: false,
        });
      },

      addChord: (symbol = "C", atIndex) => get().commitProject((project) => {
        const chords = [...project.chords];
        const index = atIndex === undefined ? chords.length : Math.max(0, Math.min(atIndex, chords.length));
        const chord = makeChord(symbol);
        chords.splice(index, 0, chord);
        return { ...project, chords, selectedChordId: chord.id };
      }),

      addChordSequence: (symbols, replace = false) => get().commitProject((project) => {
        const nextChords = symbols.filter(Boolean).map((symbol) => makeChord(symbol));
        return {
          ...project,
          chords: replace ? nextChords : [...project.chords, ...nextChords],
          selectedChordId: nextChords.at(-1)?.id ?? project.selectedChordId,
        };
      }),

      updateChord: (id, patch) => get().commitProject((project) => ({
        ...project,
        chords: project.chords.map((chord) => chord.id === id ? { ...chord, ...patch } : chord),
      })),

      removeChord: (id) => get().commitProject((project) => ({
        ...project,
        chords: project.chords.filter((chord) => chord.id !== id),
        selectedChordId: project.selectedChordId === id ? null : project.selectedChordId,
      })),

      duplicateChord: (id) => get().commitProject((project) => {
        const index = project.chords.findIndex((chord) => chord.id === id);
        if (index < 0) return project;
        const duplicate = { ...project.chords[index], id: createId("chord"), source: "user" as const };
        const chords = [...project.chords];
        chords.splice(index + 1, 0, duplicate);
        return { ...project, chords, selectedChordId: duplicate.id };
      }),

      moveChord: (from, to) => get().commitProject((project) => {
        if (from === to || from < 0 || to < 0 || from >= project.chords.length || to >= project.chords.length) return project;
        const chords = [...project.chords];
        const [moved] = chords.splice(from, 1);
        chords.splice(to, 0, moved);
        return { ...project, chords };
      }),

      selectChord: (id) => set((state) => (
        id === null || state.project.chords.some((chord) => chord.id === id)
          ? { project: { ...state.project, selectedChordId: id } }
          : state
      )),

      setTracks: (tracks) => get().commitProject((project) => ({ ...project, tracks })),

      addVoiceTrack: (track) => get().commitProject((project) => ({
        ...project,
        tracks: [
          ...project.tracks,
          {
            id: createId("track"),
            name: track?.name ?? `Voice ${project.tracks.filter((item) => item.role === "voice").length + 1}`,
            role: track?.role ?? "voice",
            instrument: track?.instrument ?? "voices",
            notes: track?.notes ?? [],
            volume: track?.volume ?? 0.72,
            pan: track?.pan ?? 0,
            muted: false,
            solo: false,
            visible: true,
            color: track?.color ?? "green",
            range: track?.range ?? { min: "C3", max: "C6" },
          },
        ],
      })),

      updateTrack: (id, patch) => get().commitProject((project) => ({
        ...project,
        tracks: project.tracks.map((track) => track.id === id ? { ...track, ...patch } : track),
      })),

      removeTrack: (id) => get().commitProject((project) => ({
        ...project,
        tracks: project.tracks.filter((track) => track.id !== id),
      })),

      addRecordingClip: (clip) => get().commitProject((project) => ({
        ...project,
        recordings: [...(project.recordings ?? []), clip],
      })),

      removeRecordingClip: (id) => get().commitProject((project) => ({
        ...project,
        recordings: (project.recordings ?? []).filter((clip) => clip.id !== id),
      })),

      setAudio: (patch) => set((state) => ({ audio: { ...state.audio, ...patch } })),
      setView: (patch) => set((state) => ({ view: { ...state.view, ...patch } })),
      setLibraryTab: (libraryTab) => set({ libraryTab }),
      toggleFavoriteProgression: (id) => set((state) => ({
        favoriteProgressions: state.favoriteProgressions.includes(id)
          ? state.favoriteProgressions.filter((item) => item !== id)
          : [...state.favoriteProgressions, id],
      })),
      setPlayback: (isPlaying) => set({ isPlaying }),
      setPlayhead: (playhead) => set({ playhead: Math.max(0, playhead) }),
      setAudioReady: (audioReady) => set({ audioReady }),
      setSuggestions: (suggestions) => set({ suggestions, suggestionsError: null }),
      setSuggestionsLoading: (suggestionsLoading) => set({ suggestionsLoading }),
      setSuggestionsError: (suggestionsError) => set({ suggestionsError }),
      setAutoSuggestions: (autoSuggestions) => set({ autoSuggestions }),
      setRecording: (isRecording, recordingUrl = null) => set({ isRecording, recordingUrl }),

      undo: () => {
        const { past, project, future } = get();
        const previous = past.at(-1);
        if (!previous) return;
        set({ project: snapshot(previous), past: past.slice(0, -1), future: [snapshot(project), ...future].slice(0, 50), activeComparison: null });
      },

      redo: () => {
        const { past, project, future } = get();
        const next = future[0];
        if (!next) return;
        set({ project: snapshot(next), past: [...past, snapshot(project)].slice(-50), future: future.slice(1), activeComparison: null });
      },
    }),
    {
      name: "harmonic-desk-v1",
      version: PERSISTENCE_VERSION,
      migrate: (persisted) => migratePersistedStudioState(persisted),
      storage: createJSONStorage(() => studioStateStorage),
      partialize: (state) => ({
        project: state.project,
        projects: state.projects,
        audio: state.audio,
        comparisonSlots: state.comparisonSlots,
        activeComparison: state.activeComparison,
        view: state.view,
        libraryTab: state.libraryTab,
        favoriteProgressions: state.favoriteProgressions,
        autoSuggestions: state.autoSuggestions,
      }),
    },
  ),
);
