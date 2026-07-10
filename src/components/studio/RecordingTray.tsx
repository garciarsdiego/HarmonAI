"use client";

import { useEffect, useMemo, useState } from "react";
import { DownloadSimple, Microphone, Trash, X } from "@phosphor-icons/react";

import { deleteRecordingBlob, getRecordingBlob } from "@/lib/audio/recording-store";
import { extensionForMimeType } from "@/lib/audio/mic-recorder";
import type { RecordingClip } from "@/lib/music/types";
import { useStudioStore } from "@/store/useStudioStore";

const safeName = (value: string) => value.replace(/[^a-z0-9-_]+/gi, "-").replace(/^-|-$/g, "") || "recording";
const EMPTY_RECORDINGS: readonly RecordingClip[] = [];

export function RecordingTray() {
  const recordings = useStudioStore((state) => state.project.recordings);
  const clips = recordings ?? EMPTY_RECORDINGS;
  const removeRecordingClip = useStudioStore((state) => state.removeRecordingClip);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const created: string[] = [];
    void Promise.all(clips.map(async (clip) => {
      const blob = await getRecordingBlob(clip.blobKey);
      if (!blob) return null;
      const url = URL.createObjectURL(blob);
      created.push(url);
      return [clip.id, url] as const;
    })).then((entries) => {
      if (!active) return;
      setUrls(Object.fromEntries(entries.filter((entry): entry is readonly [string, string] => entry !== null)));
    }).catch(() => {
      if (active) setUrls({});
    });
    return () => {
      active = false;
      for (const url of created) URL.revokeObjectURL(url);
    };
  }, [clips]);

  const totalDuration = useMemo(
    () => clips.reduce((total, clip) => total + clip.durationMs, 0),
    [clips],
  );

  if (clips.length === 0) return null;

  const download = (clipId: string) => {
    const clip = clips.find((item) => item.id === clipId);
    const url = urls[clipId];
    if (!clip || !url) return;
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${safeName(clip.name)}.${extensionForMimeType(clip.mimeType)}`;
    anchor.click();
  };

  const remove = async (clipId: string) => {
    const clip = clips.find((item) => item.id === clipId);
    if (!clip) return;
    await deleteRecordingBlob(clip.blobKey).catch(() => undefined);
    removeRecordingClip(clip.id);
    setPendingDelete(null);
  };

  return (
    <details className="recording-tray" aria-label="Microphone recordings">
      <summary>
        <span><Microphone weight="bold" /> Recorded takes</span>
        <small>{clips.length} take{clips.length === 1 ? "" : "s"} · {Math.round(totalDuration / 1000)}s</small>
      </summary>
      <div className="recording-tray-list">
        {clips.map((clip) => (
          <article className="recording-clip" key={clip.id}>
            <div className="recording-clip-meta">
              <strong>{clip.name}</strong>
              <span>Beat {clip.startBeat.toFixed(1)} · {(clip.durationMs / 1000).toFixed(1)}s</span>
            </div>
            {urls[clip.id]
              ? <audio controls preload="metadata" src={urls[clip.id]} aria-label={`Playback ${clip.name}`} />
              : <span className="recording-missing">Audio data unavailable</span>}
            <button className="icon-button" onClick={() => download(clip.id)} disabled={!urls[clip.id]} aria-label={`Download ${clip.name}`}>
              <DownloadSimple weight="bold" />
            </button>
            {pendingDelete === clip.id ? (
              <div className="recording-delete-confirm" role="group" aria-label={`Confirm deletion of ${clip.name}`}>
                <button onClick={() => void remove(clip.id)}>Delete</button>
                <button onClick={() => setPendingDelete(null)} aria-label="Cancel deletion"><X weight="bold" /></button>
              </div>
            ) : (
              <button className="icon-button danger-button" onClick={() => setPendingDelete(clip.id)} aria-label={`Delete ${clip.name}`}>
                <Trash weight="bold" />
              </button>
            )}
          </article>
        ))}
      </div>
    </details>
  );
}
