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
