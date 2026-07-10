import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultProject } from "@/lib/music/catalog";
import { useStudioStore } from "@/store/useStudioStore";
import { ProjectBar } from "./ProjectBar";

const renderProjectBar = () => render(
  <ProjectBar online onShare={vi.fn()} onExport={vi.fn()} onSettings={vi.fn()} />,
);

const projectFile = (contents: string, name = "project.harmonic.json") => {
  const file = new File([contents], name, { type: "application/json" });
  Object.defineProperty(file, "text", { value: vi.fn().mockResolvedValue(contents) });
  return file;
};

describe("ProjectBar project lifecycle", () => {
  beforeEach(() => {
    useStudioStore.setState(useStudioStore.getInitialState(), true);
  });

  afterEach(() => cleanup());

  it("starts immediately when the current starter has no changes", () => {
    const previousId = useStudioStore.getState().project.id;
    renderProjectBar();

    fireEvent.click(screen.getByRole("button", { name: "New" }));

    expect(useStudioStore.getState().project.id).not.toBe(previousId);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("offers to save before replacing unsaved work", () => {
    const current = { ...createDefaultProject(), name: "Unsaved arrangement" };
    useStudioStore.setState({ project: current, past: [createDefaultProject()] });
    renderProjectBar();

    fireEvent.click(screen.getByRole("button", { name: "New" }));
    expect(screen.getByRole("dialog", { name: "Start a new project?" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save & continue" }));

    expect(useStudioStore.getState().projects.some((project) => project.name === "Unsaved arrangement")).toBe(true);
    expect(useStudioStore.getState().project.name).toBe("Untitled harmony");
  });

  it("imports a validated project file", async () => {
    const imported = { ...createDefaultProject(), id: "project_imported", name: "Imported session" };
    renderProjectBar();

    fireEvent.change(screen.getByLabelText("Import project file"), {
      target: { files: [projectFile(JSON.stringify(imported))] },
    });

    await waitFor(() => expect(useStudioStore.getState().project.name).toBe("Imported session"));
    expect(screen.getByRole("status")).toHaveTextContent("project.harmonic.json imported");
  });

  it("reports invalid project files without replacing the current project", async () => {
    const previousId = useStudioStore.getState().project.id;
    renderProjectBar();

    fireEvent.change(screen.getByLabelText("Import project file"), {
      target: { files: [projectFile("{bad-json")] },
    });

    expect(await screen.findByRole("alert")).toHaveTextContent("not valid JSON");
    expect(useStudioStore.getState().project.id).toBe(previousId);
  });

  it("confirms before an import replaces unsaved work", async () => {
    const current = { ...createDefaultProject(), id: "project_current", name: "Work in progress" };
    const imported = { ...createDefaultProject(), id: "project_next", name: "Imported replacement" };
    useStudioStore.setState({ project: current, past: [createDefaultProject()] });
    renderProjectBar();

    fireEvent.change(screen.getByLabelText("Import project file"), {
      target: { files: [projectFile(JSON.stringify(imported), "replacement.json")] },
    });

    expect(await screen.findByRole("dialog", { name: "Import this project?" })).toBeInTheDocument();
    expect(useStudioStore.getState().project.name).toBe("Work in progress");
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(useStudioStore.getState().project.name).toBe("Imported replacement");
  });
});
