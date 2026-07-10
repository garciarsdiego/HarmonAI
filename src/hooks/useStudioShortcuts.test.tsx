import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStudioStore } from "@/store/useStudioStore";
import { useStudioShortcuts } from "./useStudioShortcuts";

function ShortcutHarness({
  onPlayToggle,
  onStop,
  onRecord,
}: {
  onPlayToggle: () => void;
  onStop: () => void;
  onRecord: () => void;
}) {
  useStudioShortcuts({ onPlayToggle, onStop, onRecord });
  return (
    <>
      <button type="button">Export</button>
      <input aria-label="Project name" />
    </>
  );
}

describe("studio shortcuts", () => {
  beforeEach(() => {
    useStudioStore.setState(useStudioStore.getInitialState(), true);
  });

  afterEach(() => cleanup());

  it("does not hijack Space from a focused button", () => {
    const onPlayToggle = vi.fn();
    render(<ShortcutHarness onPlayToggle={onPlayToggle} onStop={vi.fn()} onRecord={vi.fn()} />);

    fireEvent.keyDown(screen.getByRole("button", { name: "Export" }), { key: " ", code: "Space" });

    expect(onPlayToggle).not.toHaveBeenCalled();
  });

  it("does not trigger sensitive shortcuts while editing a field", () => {
    const onRecord = vi.fn();
    render(<ShortcutHarness onPlayToggle={vi.fn()} onStop={vi.fn()} onRecord={onRecord} />);

    fireEvent.keyDown(screen.getByRole("textbox", { name: "Project name" }), { key: "r", code: "KeyR" });

    expect(onRecord).not.toHaveBeenCalled();
  });

  it("toggles playback from the non-interactive workspace", () => {
    const onPlayToggle = vi.fn();
    render(<ShortcutHarness onPlayToggle={onPlayToggle} onStop={vi.fn()} onRecord={vi.fn()} />);

    fireEvent.keyDown(document.body, { key: " ", code: "Space" });

    expect(onPlayToggle).toHaveBeenCalledOnce();
  });
});
