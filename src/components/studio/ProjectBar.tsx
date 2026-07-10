"use client";

import { ChangeEvent, useRef, useState } from "react";
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  DownloadSimple,
  FileArrowUp,
  FilePlus,
  FloppyDisk,
  GearSix,
  ShareNetwork,
  X,
} from "@phosphor-icons/react";
import { MAX_PROJECT_FILE_BYTES, parseStudioProjectJson } from "@/lib/project-import";
import { deleteRecordingBlob, saveRecordingBlob } from "@/lib/audio/recording-store";
import type { ArchivedRecordingBlob } from "@/lib/project-archive";
import type { StudioProject } from "@/lib/music/types";
import { useStudioStore } from "@/store/useStudioStore";
import { Modal } from "./Modal";

interface ProjectBarProps {
  online: boolean;
  onShare: () => void;
  onExport: () => void;
  onSettings: () => void;
}

export function ProjectBar({ online, onShare, onExport, onSettings }: ProjectBarProps) {
  const project = useStudioStore((state) => state.project);
  const projects = useStudioStore((state) => state.projects);
  const past = useStudioStore((state) => state.past);
  const future = useStudioStore((state) => state.future);
  const renameProject = useStudioStore((state) => state.renameProject);
  const newProject = useStudioStore((state) => state.newProject);
  const importProject = useStudioStore((state) => state.importProject);
  const saveProject = useStudioStore((state) => state.saveProject);
  const undo = useStudioStore((state) => state.undo);
  const redo = useStudioStore((state) => state.redo);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingAction, setPendingAction] = useState<
    | { kind: "new" }
    | { kind: "import"; project: StudioProject; fileName: string; recordingBlobs?: ArchivedRecordingBlob[] }
    | null
  >(null);
  const [fileFeedback, setFileFeedback] = useState<{ kind: "success" | "error"; message: string } | null>(null);
  const savedVersion = projects.find((item) => item.id === project.id);
  const hasUnsavedWork = past.length > 0 && savedVersion?.updatedAt !== project.updatedAt;

  const startNewProject = () => {
    setFileFeedback(null);
    if (hasUnsavedWork) setPendingAction({ kind: "new" });
    else newProject();
  };

  const applyImport = (imported: StudioProject, fileName: string, recordingBlobs: ArchivedRecordingBlob[] = []) => {
    if (recordingBlobs.length === 0) {
      importProject(imported, { includeRecordings: recordingBlobs.length > 0 });
      setFileFeedback({ kind: "success", message: `${fileName} imported.` });
      return Promise.resolve();
    }
    return Promise.all(recordingBlobs.map(({ blobKey, blob }) => saveRecordingBlob(blobKey, blob)))
      .then(() => {
        importProject(imported, { includeRecordings: true });
        setFileFeedback({ kind: "success", message: `${fileName} imported with ${recordingBlobs.length} recording${recordingBlobs.length === 1 ? "" : "s"}.` });
      })
      .catch(async () => {
        await Promise.allSettled(recordingBlobs.map(({ blobKey }) => deleteRecordingBlob(blobKey)));
        setFileFeedback({ kind: "error", message: "The recording data could not be restored." });
      });
  };

  const chooseImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setFileFeedback(null);

    if (file.size > MAX_PROJECT_FILE_BYTES) {
      setFileFeedback({ kind: "error", message: "Project files must be 50 MB or smaller." });
      return;
    }

    try {
      const parsed = parseStudioProjectJson(await file.text());
      if (!parsed.ok) {
        setFileFeedback({ kind: "error", message: parsed.error });
        return;
      }
      if (hasUnsavedWork) setPendingAction({ kind: "import", project: parsed.project, fileName: file.name, recordingBlobs: parsed.recordingBlobs });
      else await applyImport(parsed.project, file.name, parsed.recordingBlobs);
    } catch {
      setFileFeedback({ kind: "error", message: "The selected project file could not be read." });
    }
  };

  const completePendingAction = (saveCurrent: boolean) => {
    if (!pendingAction) return;
    if (saveCurrent) saveProject();
    if (pendingAction.kind === "new") {
      newProject();
      setFileFeedback(null);
    } else {
      void applyImport(pendingAction.project, pendingAction.fileName, pendingAction.recordingBlobs);
    }
    setPendingAction(null);
  };

  return (
    <header className="project-bar">
      <div className="brand-lockup" aria-label="HarmonAI">
        <span className="brand-mark" aria-hidden="true">H</span>
        <span className="brand-name">HarmonAI</span>
      </div>

      <div className="project-title-wrap">
        <input
          key={`${project.id}:${project.name}`}
          className="project-title-input"
          defaultValue={project.name}
          onBlur={(event) => renameProject(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
          aria-label="Project name"
        />
        <span className={`save-status ${online ? "" : "is-offline"}`}>
          {online
            ? hasUnsavedWork ? "Autosaved · snapshot outdated" : savedVersion ? "Snapshot saved" : "Autosaved locally"
            : "Offline · autosaved locally"}
        </span>
      </div>

      <div className="project-actions">
        <button className="icon-button" onClick={undo} disabled={!past.length} title="Undo (Ctrl+Z)" aria-label="Undo">
          <ArrowCounterClockwise weight="bold" />
        </button>
        <button className="icon-button" onClick={redo} disabled={!future.length} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">
          <ArrowClockwise weight="bold" />
        </button>
        <span className="toolbar-divider" />
        <button className="quiet-button" onClick={startNewProject} title="Start a new project">
          <FilePlus weight="bold" /> New
        </button>
        <button className="quiet-button" onClick={() => fileInputRef.current?.click()} title="Import a HarmonAI project" aria-describedby={fileFeedback ? "project-file-feedback" : undefined}>
          <FileArrowUp weight="bold" /> Import
        </button>
        <input
          ref={fileInputRef}
          className="sr-only"
          type="file"
          accept=".json,.harmonic.json,.harmonai.json,application/json"
          tabIndex={-1}
          aria-label="Import project file"
          onChange={(event) => void chooseImportFile(event)}
        />
        <button className="quiet-button" onClick={saveProject}>
          <FloppyDisk weight="bold" /> Save
        </button>
        <button className="quiet-button" onClick={onShare}>
          <ShareNetwork weight="bold" /> Share
        </button>
        <button className="primary-button" onClick={onExport}>
          <DownloadSimple weight="bold" /> Export
        </button>
        <button className="icon-button" onClick={onSettings} title="Settings" aria-label="Settings">
          <GearSix weight="bold" />
        </button>
      </div>

      {fileFeedback && (
        <div
          id="project-file-feedback"
          className={`project-file-feedback is-${fileFeedback.kind}`}
          role={fileFeedback.kind === "error" ? "alert" : "status"}
        >
          <span>{fileFeedback.message}</span>
          <button className="icon-button small" onClick={() => setFileFeedback(null)} aria-label="Dismiss project file message"><X weight="bold" /></button>
        </div>
      )}

      {pendingAction && (
        <Modal
          title={pendingAction.kind === "new" ? "Start a new project?" : "Import this project?"}
          description={`You have unsaved changes in “${project.name}”. Save them before ${pendingAction.kind === "new" ? "starting over" : `opening ${pendingAction.fileName}`}?`}
          onClose={() => setPendingAction(null)}
          width="small"
        >
          <div className="project-replace-summary">
            <strong>{pendingAction.kind === "new" ? "New project" : pendingAction.project.name}</strong>
            <span>{pendingAction.kind === "new" ? "Loads the default starter progression." : `${pendingAction.project.chords.length} chords · ${pendingAction.project.tracks.length} tracks`}</span>
          </div>
          <div className="modal-actions project-replace-actions">
            <button className="quiet-button" onClick={() => setPendingAction(null)}>Cancel</button>
            <button className="quiet-button danger" onClick={() => void completePendingAction(false)}>Discard changes</button>
            <button className="primary-button" onClick={() => void completePendingAction(true)}>Save &amp; continue</button>
          </div>
        </Modal>
      )}
    </header>
  );
}
