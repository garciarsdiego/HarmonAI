import type { MusicalContext, StudioProject } from "./types";

/** Resolves the active tonal context at a quarter-note position. */
export const contextAtBeat = (
  project: Pick<StudioProject, "context" | "keyChanges">,
  beat: number,
): MusicalContext => {
  const position = Math.max(0, Number.isFinite(beat) ? beat : 0);
  const active = [...(project.keyChanges ?? [])]
    .filter((change) => Number.isFinite(change.beat) && change.beat <= position)
    .sort((left, right) => left.beat - right.beat)
    .at(-1);
  return active
    ? { ...project.context, tonic: active.tonic, mode: active.mode }
    : project.context;
};
