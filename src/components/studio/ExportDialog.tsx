"use client";

import {
  FileAudio,
  FileCode,
  FileImage,
  FilePdf,
  FileText,
  MusicNote,
} from "@phosphor-icons/react";
import { Modal } from "./Modal";

export type ExportFormat = "midi" | "wav" | "musicxml" | "pdf" | "png" | "json" | "archive";

const formats: Array<{ id: ExportFormat; label: string; detail: string; icon: typeof MusicNote }> = [
  { id: "midi", label: "MIDI", detail: "Tempo, chord notes, melody, voices, and bass", icon: MusicNote },
  { id: "wav", label: "WAV", detail: "Offline stereo render with current instruments", icon: FileAudio },
  { id: "musicxml", label: "MusicXML", detail: "Chord symbols, notation, and separate voices", icon: FileCode },
  { id: "pdf", label: "PDF chord sheet", detail: "Print-ready project summary and notation", icon: FilePdf },
  { id: "png", label: "PNG snapshot", detail: "High-resolution workspace capture", icon: FileImage },
  { id: "archive", label: "Project archive", detail: "Complete editable backup, including recorded takes", icon: FileText },
  { id: "json", label: "Project file", detail: "Editable project data; recordings stay on this device", icon: FileText },
];

export function ExportDialog({ onClose, onExport, busy, progress = null }: {
  onClose: () => void;
  onExport: (format: ExportFormat) => void;
  busy: ExportFormat | null;
  progress?: number | null;
}) {
  return (
    <Modal title="Export project" description="Choose a format. Exports use the current tempo, voicing, and visible tracks." onClose={onClose} width="large">
      <div className="export-grid">
        {formats.map((format) => {
          const Icon = format.icon;
          return (
            <button key={format.id} className="export-option" onClick={() => onExport(format.id)} disabled={busy !== null}>
              <Icon weight="bold" />
              <span><strong>{busy === format.id ? progress !== null ? `Rendering ${Math.round(progress * 100)}%` : "Preparing…" : format.label}</strong><small>{format.detail}</small></span>
            </button>
          );
        })}
      </div>
      <p className="modal-note">Microtonal MIDI uses per-harmony-voice channels and ±2-semitone pitch bend. The receiving application must honor pitch-bend range messages.</p>
    </Modal>
  );
}
