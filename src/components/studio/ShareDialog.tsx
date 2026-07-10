"use client";

import { useState } from "react";
import { Check, Copy, DownloadSimple, LinkSimple } from "@phosphor-icons/react";
import { createShareUrl } from "@/lib/share";
import { useStudioStore } from "@/store/useStudioStore";
import { Modal } from "./Modal";

export function ShareDialog({ onClose, onDownload }: { onClose: () => void; onDownload: () => void }) {
  const project = useStudioStore((state) => state.project);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(createShareUrl(project));
      setCopied(true);
      setError(null);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Clipboard access was denied. Download the project file instead.");
    }
  };

  return (
    <Modal title="Share project" description="Create a portable snapshot. Anyone with the link can view and copy it." onClose={onClose}>
      <div className="share-preview">
        <span className="share-icon"><LinkSimple weight="bold" /></span>
        <div>
          <strong>{project.name}</strong>
          <span>{project.context.tonic} {project.context.mode} · {project.chords.length} chords · view and copy</span>
        </div>
      </div>
      <p className="modal-note">The complete project is encoded in the link. Audio recordings are not included.</p>
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div className="modal-actions">
        <button className="quiet-button" onClick={onDownload}><DownloadSimple weight="bold" /> Project file</button>
        <button className="primary-button" onClick={copy}>{copied ? <Check weight="bold" /> : <Copy weight="bold" />} {copied ? "Copied" : "Copy link"}</button>
      </div>
    </Modal>
  );
}
