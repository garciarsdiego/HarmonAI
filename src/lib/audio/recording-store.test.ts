import { describe, expect, it } from "vitest";

import { selectOrphanedRecordingBlobKeys } from "./recording-store";

describe("recording storage cleanup", () => {
  it("selects only unreferenced, owned recording keys for deletion", () => {
    const orphaned = selectOrphanedRecordingBlobKeys(
      ["active-take", "old-take", "", 42],
      ["active-take", "missing-take", ""],
    );

    expect(orphaned).toEqual(["old-take"]);
  });

  it("does not rely on the caller keeping an iterable alive", () => {
    function* keys() {
      yield "keep";
      yield "remove";
    }

    expect(selectOrphanedRecordingBlobKeys(keys(), new Set(["keep"]))).toEqual(["remove"]);
  });
});
