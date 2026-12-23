import { useCallback, useEffect, useEffectEvent, useState } from "react";

import { sectionOf } from "./address.ts";
import { useRoute } from "./navigate-context.ts";
import type { Loaded, SettingsLoad, SettingsViews } from "./settings-load-types.ts";
import type { SectionLink } from "./settings-part.ts";
import { readSetting } from "./settings-reads.ts";

export function useSaved<View>() {
  const [saved, setSaved] = useState<Loaded<View>>();

  const ready = useCallback((view: View) => {
    setSaved({ kind: "ready", view });
  }, []);

  return { saved, ready };
}

export function useSettingsLoad(links: ReadonlyArray<SectionLink>) {
  const [loaded, setLoaded] = useState<SettingsLoad>({});
  const { address } = useRoute();
  const target = useEffectEvent(() => sectionOf(address));

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const section = target();
    const first = links.find(({ id }) => id === section)?.read;
    const start = async (key: keyof SettingsViews) => {
      const result = await readSetting(key, signal);
      if (!signal.aborted) setLoaded((current) => ({ ...current, [key]: result }));
    };
    if (first) void start(first);
    for (const { read } of links) {
      if (read && read !== first) void start(read);
    }
    return () => {
      controller.abort();
    };
  }, [links]);

  return {
    loaded,
    pending: links.some(({ read }) => read !== undefined && loaded[read] === undefined),
  };
}
