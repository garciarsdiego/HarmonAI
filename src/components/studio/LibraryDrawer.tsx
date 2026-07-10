"use client";

import { KeyboardEvent, useState } from "react";
import { CaretRight, ClockCounterClockwise, Copy, FolderOpen, MagnifyingGlass, Play, Plus, Star, Trash, X } from "@phosphor-icons/react";
import { PROGRESSION_LIBRARY } from "@/lib/music/catalog";
import { getContextualLibraryProgression } from "@/lib/music/progressions";
import type { MusicalContext } from "@/lib/music/types";
import { useStudioStore } from "@/store/useStudioStore";

export function LibraryDrawer({ onPreview, context: contextOverride }: { onPreview: (chords: string[]) => void; context?: MusicalContext }) {
  const open = useStudioStore((state) => state.view.libraryOpen);
  const setView = useStudioStore((state) => state.setView);
  const tab = useStudioStore((state) => state.libraryTab);
  const setTab = useStudioStore((state) => state.setLibraryTab);
  const projects = useStudioStore((state) => state.projects);
  const past = useStudioStore((state) => state.past);
  const projectContext = useStudioStore((state) => state.project.context);
  const context = contextOverride ?? projectContext;
  const favorites = useStudioStore((state) => state.favoriteProgressions);
  const toggleFavorite = useStudioStore((state) => state.toggleFavoriteProgression);
  const restoreHistory = useStudioStore((state) => state.restoreHistory);
  const addChordSequence = useStudioStore((state) => state.addChordSequence);
  const loadProject = useStudioStore((state) => state.loadProject);
  const deleteProject = useStudioStore((state) => state.deleteProject);
  const restoreDeletedProject = useStudioStore((state) => state.restoreDeletedProject);
  const duplicateProject = useStudioStore((state) => state.duplicateProject);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [deletedName, setDeletedName] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const libraryTabs = ["progressions", "projects", "history"] as const;
  const visibleProgressions = PROGRESSION_LIBRARY
    .filter((item) => !favoritesOnly || favorites.includes(item.id))
    .filter((item) => `${item.name} ${item.style} ${item.technique} ${item.roman.join(" ")}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((left, right) => Number(favorites.includes(right.id)) - Number(favorites.includes(left.id)));

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const currentIndex = libraryTabs.indexOf(tab);
    const nextIndex = event.key === "Home" ? 0 : event.key === "End"
      ? libraryTabs.length - 1
      : (currentIndex + (event.key === "ArrowLeft" ? -1 : 1) + libraryTabs.length) % libraryTabs.length;
    const next = libraryTabs[nextIndex];
    setTab(next);
    window.requestAnimationFrame(() => document.getElementById(`library-tab-${next}`)?.focus());
  };

  const confirmDelete = (id: string) => {
    const project = projects.find((item) => item.id === id);
    if (!project) return;
    deleteProject(id);
    setDeletedName(project.name);
    setPendingDeleteId(null);
  };

  if (!open) return null;

  return (
    <aside id="library-drawer" className="library-drawer" aria-labelledby="library-title">
      <div className="drawer-header">
        <div>
          <span className="section-label">Library</span>
          <h2 id="library-title">Musical starting points</h2>
        </div>
        <button className="icon-button" onClick={() => setView({ libraryOpen: false })} aria-label="Close library"><X weight="bold" /></button>
      </div>
      <div className="segmented-tabs is-three" role="tablist" aria-label="Library sections">
        <button
          id="library-tab-progressions"
          className={tab === "progressions" ? "is-active" : ""}
          role="tab"
          aria-selected={tab === "progressions"}
          aria-controls="library-panel-progressions"
          tabIndex={tab === "progressions" ? 0 : -1}
          onKeyDown={handleTabKeyDown}
          onClick={() => setTab("progressions")}
        >Progressions</button>
        <button
          id="library-tab-projects"
          className={tab === "projects" ? "is-active" : ""}
          role="tab"
          aria-selected={tab === "projects"}
          aria-controls="library-panel-projects"
          tabIndex={tab === "projects" ? 0 : -1}
          onKeyDown={handleTabKeyDown}
          onClick={() => setTab("projects")}
        >My projects</button>
        <button
          id="library-tab-history"
          className={tab === "history" ? "is-active" : ""}
          role="tab"
          aria-selected={tab === "history"}
          aria-controls="library-panel-history"
          tabIndex={tab === "history" ? 0 : -1}
          onKeyDown={handleTabKeyDown}
          onClick={() => setTab("history")}
        >History</button>
      </div>

      {tab === "progressions" ? (
        <div id="library-panel-progressions" className="library-list" role="tabpanel" aria-labelledby="library-tab-progressions">
          <div className="library-search">
            <label><MagnifyingGlass weight="bold" /><span className="sr-only">Search progression templates</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search templates" /></label>
            <button className={favoritesOnly ? "is-active" : ""} onClick={() => setFavoritesOnly((value) => !value)} aria-pressed={favoritesOnly} title="Show favorites only"><Star weight={favoritesOnly ? "fill" : "regular"} /> Favorites</button>
          </div>
          {!visibleProgressions.length && <div className="drawer-empty"><Star weight="bold" /><strong>No matching templates</strong><span>Change the search or favorite filter.</span></div>}
          {visibleProgressions.map((item) => {
            const chords = getContextualLibraryProgression(item, context);
            return (
            <article className="library-item" key={item.id}>
              <div className="library-item-heading">
                <div>
                  <strong>{item.name}</strong>
                  <span>{item.style} · {item.technique}</span>
                </div>
                <span className="library-item-heading-actions">
                  <button className={`icon-button small ${favorites.includes(item.id) ? "is-favorite" : ""}`} onClick={() => toggleFavorite(item.id)} title={`${favorites.includes(item.id) ? "Remove" : "Add"} favorite`} aria-label={`${favorites.includes(item.id) ? "Remove" : "Add"} ${item.name} ${favorites.includes(item.id) ? "from" : "to"} favorites`} aria-pressed={favorites.includes(item.id)}><Star weight={favorites.includes(item.id) ? "fill" : "regular"} /></button>
                  <button className="icon-button small" onClick={() => onPreview(chords)} title={`Preview in ${context.tonic}`} aria-label={`Preview ${item.name} in ${context.tonic}`}><Play weight="fill" /></button>
                </span>
              </div>
              <div className="chord-mini-sequence">
                {chords.map((chord, index) => <span key={`${chord}-${index}`}>{chord}</span>)}
              </div>
              <div className="library-item-actions">
                <button onClick={() => addChordSequence(chords, true)} title="Replace the current sequence; Undo is available">Replace</button>
                <button onClick={() => addChordSequence(chords)}><Plus weight="bold" /> Insert</button>
              </div>
            </article>
            );
          })}
        </div>
      ) : tab === "projects" ? (
        <div id="library-panel-projects" className="library-list" role="tabpanel" aria-labelledby="library-tab-projects">
          {deletedName && (
            <div className="library-undo" role="status">
              <span><strong>{deletedName}</strong> deleted.</span>
              <button onClick={() => { restoreDeletedProject(); setDeletedName(null); }}>Undo</button>
            </div>
          )}
          {!projects.length && (
            <div className="drawer-empty">
              <FolderOpen weight="bold" />
              <strong>No saved projects yet</strong>
              <span>Use Save in the project bar to keep a snapshot here.</span>
            </div>
          )}
          {projects.map((project) => (
            <article className="saved-project" key={project.id}>
              {pendingDeleteId === project.id ? (
                <div className="saved-project-confirm" role="group" aria-label={`Confirm deletion of ${project.name}`}>
                  <span>Delete <strong>{project.name}</strong>?</span>
                  <button className="danger" onClick={() => confirmDelete(project.id)}>Delete</button>
                  <button onClick={() => setPendingDeleteId(null)}>Cancel</button>
                </div>
              ) : (
                <>
                  <button className="saved-project-main" onClick={() => loadProject(project.id)}>
                    <span><strong>{project.name}</strong><small>{project.context.tonic} {project.context.mode} · {project.chords.length} chords</small></span>
                    <CaretRight weight="bold" />
                  </button>
                  <button className="icon-button small" onClick={() => duplicateProject(project.id)} title={`Duplicate ${project.name}`} aria-label={`Duplicate ${project.name}`}><Copy weight="bold" /></button>
                  <button className="icon-button small danger" onClick={() => setPendingDeleteId(project.id)} title={`Delete ${project.name}`} aria-label={`Delete ${project.name}`}><Trash weight="bold" /></button>
                </>
              )}
            </article>
          ))}
        </div>
      ) : (
        <div id="library-panel-history" className="library-list" role="tabpanel" aria-labelledby="library-tab-history">
          {!past.length && <div className="drawer-empty"><ClockCounterClockwise weight="bold" /><strong>No edit history yet</strong><span>Changes made in this session appear here. Undo remains available in the project bar.</span></div>}
          {[...past].map((project, index) => ({ project, index })).reverse().slice(0, 30).map(({ project, index }, displayIndex) => (
            <article className="saved-project history-item" key={`${project.updatedAt}-${index}`}>
              <button className="saved-project-main" onClick={() => restoreHistory(index)}>
                <span><strong>{displayIndex === 0 ? "Previous edit" : `${displayIndex + 1} edits ago`}</strong><small>{project.context.tonic} {project.context.mode} · {project.chords.length} chords · {project.tracks.reduce((sum, track) => sum + track.notes.length, 0)} notes</small></span>
                <ClockCounterClockwise weight="bold" />
              </button>
            </article>
          ))}
        </div>
      )}
    </aside>
  );
}
