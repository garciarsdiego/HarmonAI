"use client";

import { KeyboardEvent as ReactKeyboardEvent, useCallback, useMemo, useRef, useState } from "react";
import {
  Books,
  Circle,
  DownloadSimple,
  FloppyDisk,
  Guitar,
  MusicNotes,
  PianoKeys,
  ShareNetwork,
  Waveform,
  X,
} from "@phosphor-icons/react";
import type { VisualizerId } from "@/lib/music/types";
import { useDialogA11y } from "@/hooks/useDialogA11y";
import { useStudioStore } from "@/store/useStudioStore";

export function CommandPalette({ onShare, onExport }: { onShare: () => void; onExport: () => void }) {
  const open = useStudioStore((state) => state.view.commandPaletteOpen);
  const setView = useStudioStore((state) => state.setView);
  const addChord = useStudioStore((state) => state.addChord);
  const saveProject = useStudioStore((state) => state.saveProject);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const backdropRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const close = useCallback(() => {
    setView({ commandPaletteOpen: false });
    setQuery("");
    setActiveIndex(0);
  }, [setView]);

  useDialogA11y({
    open,
    containerRef: backdropRef,
    initialFocusRef: searchRef,
    onClose: close,
  });

  const commands = useMemo(() => [
    { label: "Add chord", keywords: "new harmony", icon: MusicNotes, run: () => addChord() },
    { label: "Open library", keywords: "progressions projects", icon: Books, run: () => setView({ libraryOpen: true }) },
    { label: "Show circle of fifths", keywords: "key tonal", icon: Circle, run: () => setView({ activeVisualizer: "circle" as VisualizerId }) },
    { label: "Show piano", keywords: "keyboard notes", icon: PianoKeys, run: () => setView({ activeVisualizer: "piano" as VisualizerId }) },
    { label: "Show fretboard", keywords: "guitar strings", icon: Guitar, run: () => setView({ activeVisualizer: "fretboard" as VisualizerId }) },
    { label: "Show staff", keywords: "notation score", icon: MusicNotes, run: () => setView({ activeVisualizer: "staff" as VisualizerId }) },
    { label: "Show harmony graph", keywords: "relationships network", icon: Waveform, run: () => setView({ activeVisualizer: "graph" as VisualizerId }) },
    { label: "Save project", keywords: "local snapshot", icon: FloppyDisk, run: saveProject },
    { label: "Share project", keywords: "link copy", icon: ShareNetwork, run: onShare },
    { label: "Export project", keywords: "midi wav musicxml pdf png", icon: DownloadSimple, run: onExport },
  ], [addChord, onExport, onShare, saveProject, setView]);

  const filtered = commands.filter((command) => `${command.label} ${command.keywords}`.toLowerCase().includes(query.toLowerCase()));
  const selectedIndex = Math.min(activeIndex, Math.max(0, filtered.length - 1));

  if (!open) return null;

  const runCommand = (index: number) => {
    const command = filtered[index];
    if (!command) return;
    command.run();
    close();
  };

  const handleSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (!filtered.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % filtered.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + filtered.length) % filtered.length);
    } else if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(filtered.length - 1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      runCommand(selectedIndex);
    }
  };

  return (
    <div ref={backdropRef} className="command-backdrop" onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <section className="command-palette" role="dialog" aria-modal="true" aria-label="Command palette" tabIndex={-1}>
        <div className="command-search">
          <Waveform weight="bold" />
          <label className="sr-only" htmlFor="command-search-input">Search commands</label>
          <input
            ref={searchRef}
            id="command-search-input"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls="command-results"
            aria-activedescendant={filtered[selectedIndex] ? `command-${selectedIndex}` : undefined}
            autoComplete="off"
            value={query}
            onChange={(event) => { setQuery(event.target.value); setActiveIndex(0); }}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search commands"
          />
          <button className="icon-button small" onClick={close} aria-label="Close"><X weight="bold" /></button>
        </div>
        <div id="command-results" className="command-list" role="listbox" aria-label="Available commands">
          {filtered.map((command, index) => {
            const Icon = command.icon;
            return (
              <button
                id={`command-${index}`}
                key={command.label}
                className={selectedIndex === index ? "is-active" : ""}
                role="option"
                aria-selected={selectedIndex === index}
                onMouseEnter={() => setActiveIndex(index)}
                onFocus={() => setActiveIndex(index)}
                onClick={() => runCommand(index)}
              >
                <Icon weight="bold" /> <span>{command.label}</span>
              </button>
            );
          })}
          {!filtered.length && <div className="command-empty">No matching commands</div>}
        </div>
      </section>
    </div>
  );
}
