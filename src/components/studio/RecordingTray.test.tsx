import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDefaultProject } from "@/lib/music/catalog";
import { useStudioStore } from "@/store/useStudioStore";
import { RecordingTray } from "./RecordingTray";

describe("RecordingTray store subscription", () => {
  beforeEach(() => {
    useStudioStore.setState({
      ...useStudioStore.getInitialState(),
      project: createDefaultProject(),
    }, true);
  });

  afterEach(() => cleanup());

  it("uses a stable empty snapshot when an older project has no recordings field", () => {
    expect(() => render(<RecordingTray />)).not.toThrow();
    expect(document.querySelector(".recording-tray")).not.toBeInTheDocument();
  });
});
