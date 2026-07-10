import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultProject } from "@/lib/music/catalog";
import { useStudioStore } from "@/store/useStudioStore";
import { Inspector } from "./Inspector";

const renderVoices = () => render(
  <Inspector
    analysis={null}
    relatedKeys={[]}
    localSuggestions={[]}
    onPreviewChords={vi.fn()}
    onInsertChord={vi.fn()}
    onGenerateVoices={vi.fn()}
  />,
);

describe("Inspector note editor", () => {
  beforeEach(() => {
    const initial = useStudioStore.getInitialState();
    useStudioStore.setState({
      ...initial,
      project: createDefaultProject(),
      view: { ...initial.view, inspectorTab: "voices" },
    }, true);
  });

  afterEach(() => cleanup());

  it("adds, validates, edits and deletes a melody note", () => {
    renderVoices();
    const melody = screen.getByRole("article", { name: "Melody melody track" });
    fireEvent.click(within(melody).getByText("Note editor"));
    fireEvent.click(within(melody).getByRole("button", { name: "Add note to Melody" }));

    expect(useStudioStore.getState().project.tracks[0].notes).toHaveLength(1);
    const pitch = within(melody).getByRole("textbox", { name: "Melody note 1 pitch" });
    fireEvent.change(pitch, { target: { value: "H4" } });
    fireEvent.click(within(melody).getByRole("button", { name: "Apply changes to Melody note 1" }));
    expect(within(melody).getByRole("alert")).toHaveTextContent("Enter a pitch from octave -1 to 9");
    expect(useStudioStore.getState().project.tracks[0].notes[0].note).toBe("C4");

    fireEvent.change(pitch, { target: { value: "D5" } });
    fireEvent.change(within(melody).getByRole("spinbutton", { name: "Melody note 1 start beat" }), { target: { value: "2" } });
    fireEvent.change(within(melody).getByRole("spinbutton", { name: "Melody note 1 duration in beats" }), { target: { value: "1.5" } });
    fireEvent.change(within(melody).getByRole("spinbutton", { name: "Melody note 1 velocity" }), { target: { value: "0.6" } });
    fireEvent.click(within(melody).getByRole("button", { name: "Apply changes to Melody note 1" }));

    expect(useStudioStore.getState().project.tracks[0].notes[0]).toMatchObject({ note: "D5", start: 2, duration: 1.5, velocity: 0.6 });

    fireEvent.click(within(melody).getByRole("button", { name: "Delete Melody note 1" }));
    expect(useStudioStore.getState().project.tracks[0].notes).toHaveLength(0);
  });

  it("resets a note draft with Escape", () => {
    const project = createDefaultProject();
    project.tracks[0].notes = [{ id: "note_1", note: "C4", start: 0, duration: 1, velocity: 0.8 }];
    useStudioStore.setState({ project });
    renderVoices();
    const melody = screen.getByRole("article", { name: "Melody melody track" });
    fireEvent.click(within(melody).getByText("Note editor"));
    const pitch = within(melody).getByRole("textbox", { name: "Melody note 1 pitch" });

    fireEvent.change(pitch, { target: { value: "F#5" } });
    fireEvent.keyDown(pitch, { key: "Escape" });

    expect(pitch).toHaveValue("C4");
    expect(useStudioStore.getState().project.tracks[0].notes[0].note).toBe("C4");
  });

  it("adds melody, harmony and bass track roles", () => {
    renderVoices();
    const role = screen.getByRole("combobox", { name: "New track role" });
    fireEvent.change(role, { target: { value: "bass" } });
    fireEvent.click(screen.getByRole("button", { name: "Add bass track" }));

    const added = useStudioStore.getState().project.tracks.at(-1);
    expect(added).toMatchObject({ role: "bass", instrument: "bass", range: { min: "E1", max: "C4" } });
  });

  it("accepts quarter-tone spelling when the project uses 24-TET", () => {
    const project = createDefaultProject();
    project.context.temperament = "24-tet";
    project.tracks[0].notes = [{ id: "note_micro", note: "C4", start: 0, duration: 1, velocity: 0.8 }];
    useStudioStore.setState({ project });
    renderVoices();
    const melody = screen.getByRole("article", { name: "Melody melody track" });
    const minimum = within(melody).getByRole("textbox", { name: "Melody minimum pitch" });
    fireEvent.change(minimum, { target: { value: "C^4" } });
    fireEvent.keyDown(minimum, { key: "Enter" });
    expect(useStudioStore.getState().project.tracks[0].range.min).toBe("C^4");
    fireEvent.click(within(melody).getByText("Note editor"));
    fireEvent.change(within(melody).getByRole("textbox", { name: "Melody note 1 pitch" }), { target: { value: "C^4" } });
    fireEvent.click(within(melody).getByRole("button", { name: "Apply changes to Melody note 1" }));

    expect(useStudioStore.getState().project.tracks[0].notes[0].note).toBe("C^4");
  });

  it("rejects an invalid or inverted playable range", () => {
    renderVoices();
    const melody = screen.getByRole("article", { name: "Melody melody track" });
    const minimum = within(melody).getByRole("textbox", { name: "Melody minimum pitch" });
    const maximum = within(melody).getByRole("textbox", { name: "Melody maximum pitch" });

    fireEvent.change(minimum, { target: { value: "C^4" } });
    fireEvent.keyDown(minimum, { key: "Enter" });
    expect(within(melody).getByRole("alert")).toHaveTextContent("require 24-TET");
    expect(useStudioStore.getState().project.tracks[0].range.min).toBe("C4");

    fireEvent.change(minimum, { target: { value: "C7" } });
    fireEvent.change(maximum, { target: { value: "C6" } });
    fireEvent.keyDown(maximum, { key: "Enter" });
    expect(within(melody).getByRole("alert")).toHaveTextContent("Maximum range must be at or above");
    expect(useStudioStore.getState().project.tracks[0].range).toEqual({ min: "C4", max: "C6" });
  });
});
