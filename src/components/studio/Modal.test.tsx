import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useState } from "react";
import { Modal } from "./Modal";

function ModalHarness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open settings</button>
      {open && (
        <Modal title="Test dialog" description="Focus behavior" onClose={() => setOpen(false)}>
          <button>First action</button>
          <button>Last action</button>
        </Modal>
      )}
    </>
  );
}

describe("Modal accessibility behavior", () => {
  afterEach(() => cleanup());

  it("makes the background inert, closes with Escape and restores focus", async () => {
    render(<ModalHarness />);
    const trigger = screen.getByRole("button", { name: "Open settings" });
    trigger.focus();
    fireEvent.click(trigger);

    await waitFor(() => expect(screen.getByRole("button", { name: "Close Test dialog" })).toHaveFocus());
    expect(trigger).toHaveAttribute("aria-hidden", "true");

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
    expect(trigger).not.toHaveAttribute("aria-hidden");
  });

  it("wraps Tab focus within the dialog", async () => {
    render(<ModalHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Open settings" }));
    const last = await screen.findByRole("button", { name: "Last action" });
    last.focus();

    fireEvent.keyDown(last, { key: "Tab" });

    expect(screen.getByRole("button", { name: "Close Test dialog" })).toHaveFocus();
  });
});
