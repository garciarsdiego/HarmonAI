import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDefaultProject, makeChord } from "@/lib/music/catalog";
import { useStudioStore } from "@/store/useStudioStore";
import { Timeline } from "./Timeline";

describe("Timeline keyboard controls", () => {
  afterEach(cleanup);

  beforeEach(() => {
    const project = {
      ...createDefaultProject(),
      chords: [makeChord("Cmaj7"), makeChord("Dm7"), makeChord("G7")],
      selectedChordId: null,
    };
    useStudioStore.setState({ ...useStudioStore.getInitialState(), project }, true);
  });

  it("selects, reorders, duplicates and deletes without drag and drop", () => {
    render(<Timeline />);
    let chords = screen.getAllByRole("listitem");

    fireEvent.keyDown(chords[0], { key: "Enter" });
    expect(useStudioStore.getState().project.selectedChordId).toBe(useStudioStore.getState().project.chords[0].id);

    const movedId = useStudioStore.getState().project.chords[1].id;
    fireEvent.keyDown(chords[1], { key: "ArrowLeft", altKey: true });
    expect(useStudioStore.getState().project.chords[0].id).toBe(movedId);

    chords = screen.getAllByRole("listitem");
    fireEvent.keyDown(chords[0], { key: "d", ctrlKey: true });
    expect(useStudioStore.getState().project.chords).toHaveLength(4);

    chords = screen.getAllByRole("listitem");
    fireEvent.keyDown(chords[0], { key: "Delete" });
    expect(useStudioStore.getState().project.chords).toHaveLength(3);
  });

  it("inserts a chord dropped from the tonal map at the drop position", () => {
    render(<Timeline />);
    const chords = screen.getAllByRole("listitem");
    const dataTransfer = {
      getData: (type: string) => type === "application/x-harmonai-chord" ? "Fmaj7" : "",
    };

    fireEvent.drop(chords[1], { clientX: 1, dataTransfer });

    expect(useStudioStore.getState().project.chords.map((chord) => chord.symbol)).toEqual(["Cmaj7", "Fmaj7", "Dm7", "G7"]);
  });

  it("accepts pointer-based tonal-map drops when SVG native dragging is unavailable", () => {
    render(<Timeline />);

    window.dispatchEvent(new CustomEvent("harmonai:insert-chord", { detail: { symbol: "Am7", index: 2 } }));

    expect(useStudioStore.getState().project.chords.map((chord) => chord.symbol)).toEqual(["Cmaj7", "Dm7", "Am7", "G7"]);
  });

  it("shows the pending insertion position while a tonal-map chord is dragged", () => {
    render(<Timeline />);

    fireEvent(window, new CustomEvent("harmonai:chord-drag-position", { detail: { index: 1 } }));

    expect(screen.getByTestId("chord-drop-indicator")).toHaveStyle({ left: "33.33333333333333%" });
  });
});
