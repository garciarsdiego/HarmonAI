import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { createDefaultProject, makeChord } from "@/lib/music/catalog";
import { useStudioStore } from "@/store/useStudioStore";
import { Timeline } from "./Timeline";

describe("Timeline keyboard controls", () => {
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
});
