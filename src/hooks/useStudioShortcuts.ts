"use client";

import { useEffect } from "react";
import type { VisualizerId } from "@/lib/music/types";
import { useStudioStore } from "@/store/useStudioStore";

const views: VisualizerId[] = ["circle", "piano", "fretboard", "staff", "graph"];

const INTERACTIVE_SELECTOR = [
  "a[href]",
  "button",
  "input",
  "select",
  "textarea",
  "summary",
  "[contenteditable='true']",
  "[role='button']",
  "[role='tab']",
  "[role='option']",
  "[role='menuitem']",
  "[role='slider']",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

const isInteractiveTarget = (target: EventTarget | null) => {
  const element = target as HTMLElement | null;
  return Boolean(element?.closest(INTERACTIVE_SELECTOR));
};

export function useStudioShortcuts({ onPlayToggle, onStop, onRecord }: {
  onPlayToggle: () => void;
  onStop: () => void;
  onRecord: () => void;
}) {
  const addChord = useStudioStore((state) => state.addChord);
  const undo = useStudioStore((state) => state.undo);
  const redo = useStudioStore((state) => state.redo);
  const setView = useStudioStore((state) => state.setView);
  const context = useStudioStore((state) => state.project.context);
  const audio = useStudioStore((state) => state.audio);
  const setAudio = useStudioStore((state) => state.setAudio);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      if (isInteractiveTarget(event.target)) return;

      const command = event.ctrlKey || event.metaKey;
      if (command && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setView({ commandPaletteOpen: true });
        return;
      }
      if (command && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo(); else undo();
        return;
      }
      if (command || event.altKey) return;
      if (event.code === "Space") {
        event.preventDefault();
        onPlayToggle();
      } else if (event.key.toLowerCase() === "a") {
        event.preventDefault();
        addChord(context.tonic);
      } else if (event.key.toLowerCase() === "r") {
        event.preventDefault();
        onRecord();
      } else if (event.key.toLowerCase() === "l") {
        event.preventDefault();
        useStudioStore.getState().commitProject((project) => ({ ...project, loop: { ...project.loop, enabled: !project.loop.enabled } }));
      } else if (event.key.toLowerCase() === "m") {
        event.preventDefault();
        setAudio({ metronome: !audio.metronome });
      } else if (event.key === "Escape") {
        onStop();
      } else if (/^[1-5]$/.test(event.key)) {
        setView({ activeVisualizer: views[Number(event.key) - 1] });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [addChord, audio.metronome, context.tonic, onPlayToggle, onRecord, onStop, redo, setAudio, setView, undo]);
}
