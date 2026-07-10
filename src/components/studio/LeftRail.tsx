"use client";

import { Books, FolderOpen, MusicNotes, SlidersHorizontal } from "@phosphor-icons/react";
import { useStudioStore } from "@/store/useStudioStore";

export function LeftRail({ onSettings }: { onSettings: () => void }) {
  const libraryOpen = useStudioStore((state) => state.view.libraryOpen);
  const libraryTab = useStudioStore((state) => state.libraryTab);
  const setView = useStudioStore((state) => state.setView);
  const setLibraryTab = useStudioStore((state) => state.setLibraryTab);

  return (
    <nav className="left-rail" aria-label="Workspace">
      <button
        className={`rail-button ${!libraryOpen ? "is-active" : ""}`}
        onClick={() => setView({ libraryOpen: false })}
        title="Studio"
        aria-label="Studio"
        aria-current={!libraryOpen ? "page" : undefined}
      >
        <MusicNotes weight="fill" />
      </button>
      <button
        className={`rail-button ${libraryOpen && libraryTab === "progressions" ? "is-active" : ""}`}
        onClick={() => {
          if (libraryOpen && libraryTab === "progressions") setView({ libraryOpen: false });
          else {
            setLibraryTab("progressions");
            setView({ libraryOpen: true });
          }
        }}
        title="Library"
        aria-label="Library"
        aria-controls="library-drawer"
        aria-expanded={libraryOpen && libraryTab === "progressions"}
      >
        <Books weight="bold" />
      </button>
      <button
        className={`rail-button ${libraryOpen && libraryTab === "projects" ? "is-active" : ""}`}
        onClick={() => {
          if (libraryOpen && libraryTab === "projects") setView({ libraryOpen: false });
          else {
            setLibraryTab("projects");
            setView({ libraryOpen: true });
          }
        }}
        title="Projects"
        aria-label="Projects"
        aria-controls="library-drawer"
        aria-expanded={libraryOpen && libraryTab === "projects"}
      >
        <FolderOpen weight="bold" />
      </button>
      <span className="rail-spacer" />
      <button className="rail-button" onClick={onSettings} title="Settings" aria-label="Settings">
        <SlidersHorizontal weight="bold" />
      </button>
    </nav>
  );
}
