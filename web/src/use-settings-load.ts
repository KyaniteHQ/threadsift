import { useCallback, useEffect, useState } from "react";

import { sectionOf } from "./routing.ts";
import type { Loaded, SettingsLoad, SettingsViews } from "./settings-load-types.ts";
import type { SectionLink } from "./settings-part.ts";
import { SETTINGS_READS, settled } from "./settings-reads.ts";

export function useSaved<View>() {
  const [saved, setSaved] = useState<Loaded<View>>();

  const ready = useCallback((view: View) => {
    setSaved({ kind: "ready", view });
  }, []);

  return { saved, ready };
}

type SectionView = SettingsViews[keyof SettingsViews];
const READS = Object.entries(SETTINGS_READS);

export function useSettingsLoad(links: ReadonlyArray<SectionLink>) {
  const [loaded, setLoaded] = useState<SettingsLoad>({});

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const target = sectionOf(window.location.href);
    const first = links.find(({ id }) => id === target)?.read;
    const start = async (key: string, read: (signal: AbortSignal) => Promise<SectionView>) => {
      const result = await settled(read, signal);
      if (!signal.aborted) setLoaded((current) => ({ ...current, [key]: result }));
    };
    if (first) void start(first, SETTINGS_READS[first]);
    for (const [key, read] of READS) {
      if (key !== first) void start(key, read);
    }
    return () => {
      controller.abort();
    };
  }, [links]);

  return { loaded, pending: Object.keys(loaded).length < READS.length };
}
