"use client";

import { useEffect, useRef, useState } from "react";

export function ServiceWorkerRegister() {
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const applying = useRef(false);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    let cancelled = false;
    let intervalId: number | undefined;
    let registration: ServiceWorkerRegistration | null = null;
    const onControllerChange = () => {
      if (applying.current) window.location.reload();
    };
    const checkWaiting = () => {
      if (!cancelled && registration?.waiting && navigator.serviceWorker.controller) {
        setWaitingWorker(registration.waiting);
      }
    };
    const checkForUpdate = () => void registration?.update().catch(() => undefined);

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    const revision = process.env.NEXT_PUBLIC_HARMONAI_BUILD_REVISION;
    const serviceWorkerUrl = revision ? `/sw.js?revision=${encodeURIComponent(revision)}` : "/sw.js";
    void navigator.serviceWorker.register(serviceWorkerUrl).then((nextRegistration) => {
      if (cancelled) return;
      registration = nextRegistration;
      checkWaiting();
      registration.addEventListener("updatefound", () => {
        const installing = registration?.installing;
        installing?.addEventListener("statechange", () => {
          if (installing.state === "installed") checkWaiting();
        });
      });
      intervalId = window.setInterval(checkForUpdate, 60 * 60_000);
      window.addEventListener("online", checkForUpdate);
    }).catch(() => {
      // The app stays fully usable online if registration is unavailable.
    });

    return () => {
      cancelled = true;
      if (intervalId !== undefined) window.clearInterval(intervalId);
      window.removeEventListener("online", checkForUpdate);
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  if (!waitingWorker) return null;
  return (
    <aside className="pwa-update" role="status" aria-label="Application update available">
      <span><strong>Update ready</strong> Your project is stored locally.</span>
      <button
        onClick={() => {
          applying.current = true;
          waitingWorker.postMessage({ type: "SKIP_WAITING" });
        }}
      >Reload and update</button>
      <button onClick={() => setWaitingWorker(null)} aria-label="Dismiss update notice">Later</button>
    </aside>
  );
}
