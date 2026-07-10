import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDefaultProject } from "@/lib/music/catalog";
import { CircleOfFifths } from "./CircleOfFifths";

describe("CircleOfFifths pointer drag", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete (document as unknown as { elementFromPoint?: unknown }).elementFromPoint;
  });

  it("emits a timeline insertion when a chord is dragged with a pointer", () => {
    const dropTarget = document.createElement("div");
    dropTarget.dataset.chordDropIndex = "1";
    dropTarget.dataset.chordDropKind = "chord";
    vi.spyOn(dropTarget, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, width: 100, height: 20, top: 0, right: 100, bottom: 20, left: 0, toJSON: () => ({}),
    });
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: vi.fn(() => dropTarget) });
    const inserted = vi.fn();
    window.addEventListener("harmonai:insert-chord", inserted);

    render(<CircleOfFifths context={createDefaultProject().context} />);
    const chord = screen.getByRole("button", { name: "C major, tonic, in current mode" });
    Object.assign(chord, { setPointerCapture: vi.fn() });
    fireEvent.pointerDown(chord, { button: 0, clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(chord, { clientX: 30, clientY: 10, pointerId: 1 });
    expect(screen.getByText("Dragging C")).toBeVisible();
    fireEvent.pointerUp(chord, { clientX: 80, clientY: 10, pointerId: 1 });

    expect(inserted).toHaveBeenCalledTimes(1);
    expect((inserted.mock.calls[0][0] as CustomEvent).detail).toEqual({ symbol: "C", index: 2 });
    window.removeEventListener("harmonai:insert-chord", inserted);
  });
});
