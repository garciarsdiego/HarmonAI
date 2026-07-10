"use client";

import { ReactNode, useCallback, useEffect, useId, useRef } from "react";
import { X } from "@phosphor-icons/react";
import { useDialogA11y } from "@/hooks/useDialogA11y";

export function Modal({ title, description, children, onClose, width = "medium" }: {
  title: string;
  description?: string;
  children: ReactNode;
  onClose: () => void;
  width?: "small" | "medium" | "large";
}) {
  const backdropRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  const titleId = useId();
  const descriptionId = useId();
  const close = useCallback(() => onCloseRef.current(), []);
  useDialogA11y({ open: true, containerRef: backdropRef, onClose: close });

  return (
    <div ref={backdropRef} className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <section
        className={`modal-panel modal-${width}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
      >
        <header className="modal-header">
          <div>
            <h2 id={titleId}>{title}</h2>
            {description && <p id={descriptionId}>{description}</p>}
          </div>
          <button className="icon-button" onClick={close} aria-label={`Close ${title}`}><X weight="bold" /></button>
        </header>
        <div className="modal-content">{children}</div>
      </section>
    </div>
  );
}
