import { beforeEach, describe, expect, it } from "vitest";
import { createDefaultProject } from "@/lib/music/catalog";
import { useStudioStore } from "./useStudioStore";

const projectNamed = (id: string, name: string) => ({
  ...createDefaultProject(),
  id,
  name,
});

describe("studio project snapshots", () => {
  beforeEach(() => {
    localStorage.clear();
    useStudioStore.setState(useStudioStore.getInitialState(), true);
  });

  it("duplicates the saved snapshot that was requested", () => {
    const current = projectNamed("project-current", "Current sketch");
    const requested = {
      ...projectNamed("project-requested", "Saved cadence"),
      chords: createDefaultProject().chords.slice(0, 2),
    };
    useStudioStore.setState({ project: current, projects: [current, requested] });

    useStudioStore.getState().duplicateProject(requested.id);

    const state = useStudioStore.getState();
    expect(state.project.id).not.toBe(requested.id);
    expect(state.project.name).toBe("Saved cadence copy");
    expect(state.project.chords).toHaveLength(2);
    expect(state.projects[0].id).toBe(state.project.id);
  });

  it("can restore the most recently deleted snapshot", () => {
    const saved = projectNamed("project-saved", "Recoverable project");
    useStudioStore.setState({ projects: [saved] });

    useStudioStore.getState().deleteProject(saved.id);
    expect(useStudioStore.getState().projects).toHaveLength(0);

    useStudioStore.getState().restoreDeletedProject();
    expect(useStudioStore.getState().projects.map((project) => project.id)).toContain(saved.id);
    expect(useStudioStore.getState().lastDeletedProject).toBeNull();
  });

  it("imports every project as a new local copy and retains its source identity", () => {
    const imported = projectNamed("shared-original", "Shared sketch");
    useStudioStore.getState().importProject(imported);

    const state = useStudioStore.getState();
    expect(state.project.id).not.toBe("shared-original");
    expect(state.project.sourceProjectId).toBe("shared-original");
    expect(state.projects).toHaveLength(1);
  });

  it("normalizes invalid concert pitch values at the store boundary", () => {
    useStudioStore.getState().updateContext({ concertPitch: 999 });
    expect(useStudioStore.getState().project.context.concertPitch).toBe(480);

    useStudioStore.getState().updateContext({ concertPitch: Number.NaN });
    expect(useStudioStore.getState().project.context.concertPitch).toBe(480);
  });

  it("clears project-specific suggestions when loading a saved project", () => {
    const saved = projectNamed("project-saved", "Saved cadence");
    useStudioStore.setState({
      projects: [saved],
      suggestions: [{
        id: "old-suggestion",
        title: "Old suggestion",
        description: "Must not leak into the saved project.",
        chords: ["C"],
        source: "ai",
        technique: "test",
        tension: 1,
        confidence: 1,
        tags: [],
        explanation: "test",
      }],
      suggestionsLoading: true,
      suggestionsError: "previous failure",
    });

    useStudioStore.getState().loadProject(saved.id);

    expect(useStudioStore.getState().suggestions).toEqual([]);
    expect(useStudioStore.getState().suggestionsLoading).toBe(false);
    expect(useStudioStore.getState().suggestionsError).toBeNull();
  });

  it("keeps the requested library section in shared UI state", () => {
    useStudioStore.getState().setLibraryTab("projects");
    expect(useStudioStore.getState().libraryTab).toBe("projects");
  });

  it("captures and switches between A/B arrangement alternatives", () => {
    useStudioStore.getState().captureComparison("a");
    useStudioStore.getState().addChord("Dm7");
    useStudioStore.getState().captureComparison("b");

    expect(useStudioStore.getState().comparisonSlots.a?.chords).toHaveLength(4);
    expect(useStudioStore.getState().comparisonSlots.b?.chords).toHaveLength(5);

    useStudioStore.getState().activateComparison("a");
    expect(useStudioStore.getState().project.chords).toHaveLength(4);
    expect(useStudioStore.getState().activeComparison).toBe("a");
  });
});
