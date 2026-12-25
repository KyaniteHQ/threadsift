import { useCallback, useEffect, useEffectEvent, useState } from "react";

import { settingAt } from "../base/address.ts";
import type { SettingId } from "../base/address.ts";
import { useRoute } from "../base/navigate-context.ts";
import type { Loaded, SettingsLoad, SettingsViews } from "./settings-load-types.ts";
import { readSetting } from "./settings-reads.ts";

export function useSaved<View>() {
  const [saved, setSaved] = useState<Loaded<View>>();

  const ready = useCallback((view: View) => {
    setSaved({ kind: "ready", view });
  }, []);

  return { saved, ready };
}

type Read = keyof SettingsViews;

const READS: ReadonlyArray<readonly [Read, SettingId]> = [
  ["ai", "ai"],
  ["grokBot", "grok-bot"],
  ["botUpdate", "threadsift-bot"],
  ["x", "x-posts"],
  ["reddit", "reddit"],
  ["redditAccount", "reddit"],
  ["github", "github"],
  ["obsidian", "obsidian"],
  ["backup", "backup"],
  ["tokens", "tokens"],
];

function readsFrom(shown: SettingId | null): ReadonlyArray<Read> {
  const first = READS.filter(([, id]) => id === shown);
  const rest = READS.filter(([, id]) => id !== shown);

  return [...first, ...rest].map(([read]) => read);
}

export function useSettingsLoad() {
  const [loaded, setLoaded] = useState<SettingsLoad>({});
  const { address } = useRoute();
  const reads = useEffectEvent(() => readsFrom(settingAt(address)));

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const start = async (read: Read) => {
      const result = await readSetting(read, signal);
      if (!signal.aborted) setLoaded((current) => ({ ...current, [read]: result }));
    };
    for (const read of reads()) void start(read);

    return () => {
      controller.abort();
    };
  }, []);

  return { loaded, pending: READS.some(([read]) => loaded[read] === undefined) };
}
