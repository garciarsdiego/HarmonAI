"use client";

import { useEffect, useSyncExternalStore } from "react";
import { decodeProject } from "@/lib/share";
import { useStudioStore } from "@/store/useStudioStore";

export function useStudioBoot() {
  const hydrated = useSyncExternalStore(
    () => () => undefined,
    // IndexedDB hydration is asynchronous. Rendering the client shell right
    // away prevents a failed or slow browser database from trapping the
    // workspace on its loading screen; Zustand applies restored state when it
    // becomes available.
    () => true,
    () => false,
  );
  const online = useSyncExternalStore(
    (onChange) => {
      window.addEventListener("online", onChange);
      window.addEventListener("offline", onChange);
      return () => {
        window.removeEventListener("online", onChange);
        window.removeEventListener("offline", onChange);
      };
    },
    () => navigator.onLine,
    () => true,
  );
  const importProject = useStudioStore((state) => state.importProject);

  useEffect(() => {
    const encoded = window.location.hash.startsWith("#share=") ? window.location.hash.slice(7) : null;
    if (encoded) {
      const project = decodeProject(encoded);
      if (project) importProject({ ...project, name: `${project.name} shared copy` });
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    }

  }, [importProject]);

  return { hydrated, online };
}
