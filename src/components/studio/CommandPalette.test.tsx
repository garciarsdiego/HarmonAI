import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStudioStore } from "@/store/useStudioStore";
import { CommandPalette } from "./CommandPalette";

describe("CommandPalette keyboard navigation", () => {
  beforeEach(() => {
    useStudioStore.setState(useStudioStore.getInitialState(), true);
    useStudioStore.getState().setView({ commandPaletteOpen: true });
  });

  afterEach(() => cleanup());

  it("moves through results and runs the active command with Enter", async () => {
    render(<CommandPalette onShare={vi.fn()} onExport={vi.fn()} />);
    const search = screen.getByRole("combobox", { name: "Search commands" });
    await waitFor(() => expect(search).toHaveFocus());

    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(screen.getByRole("option", { name: "Open library" })).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(search, { key: "Enter" });

    expect(useStudioStore.getState().view.libraryOpen).toBe(true);
    expect(useStudioStore.getState().view.commandPaletteOpen).toBe(false);
  });

  it("closes reliably with Escape while the search input is focused", async () => {
    render(<CommandPalette onShare={vi.fn()} onExport={vi.fn()} />);
    const search = screen.getByRole("combobox", { name: "Search commands" });
    await waitFor(() => expect(search).toHaveFocus());

    fireEvent.keyDown(search, { key: "Escape" });

    expect(useStudioStore.getState().view.commandPaletteOpen).toBe(false);
  });
});
