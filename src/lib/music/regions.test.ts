import { describe, expect, it } from "vitest";
import { createDefaultProject } from "./catalog";
import { contextAtBeat } from "./regions";

describe("tonal regions", () => {
  it("uses the latest key change at or before the playhead", () => {
    const project = createDefaultProject();
    project.keyChanges = [
      { id: "g", beat: 8, tonic: "G", mode: "major" },
      { id: "d", beat: 16, tonic: "D", mode: "mixolydian" },
    ];
    expect(contextAtBeat(project, 7).tonic).toBe("C");
    expect(contextAtBeat(project, 8).tonic).toBe("G");
    expect(contextAtBeat(project, 24)).toMatchObject({ tonic: "D", mode: "mixolydian" });
  });
});
