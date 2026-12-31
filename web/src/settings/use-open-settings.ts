import { createContext, useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";

import { pathOf, settingAt, settingPath, SETTINGS_PATH } from "../base/address.ts";
import type { SettingId } from "../base/address.ts";
import { useRoute } from "../base/navigate-context.ts";
import type { Route } from "../base/routing.ts";

interface OpenSettings {
  readonly open: ReadonlyArray<SettingId>;
  readonly toggle: (id: SettingId, shown: boolean) => void;
}

export const OpenSettingsContext = createContext<OpenSettings | null>(null);

export const triggerId = (id: SettingId) => `${id}-setting`;

function without(open: ReadonlyArray<SettingId>, id: SettingId): ReadonlyArray<SettingId> {
  return open.filter((each) => each !== id);
}

function useArrival(named: SettingId | null, visit: number, now: Route["now"]): void {
  const arrive = useEffectEvent((shown: number) => {
    if (named === null || shown !== now().visit) return;

    const trigger = document.getElementById(triggerId(named));

    trigger?.focus({ preventScroll: true });
    trigger?.scrollIntoView({ block: "start" });
  });

  useEffect(() => {
    arrive(visit);
  }, [visit]);
}

export function useOpenSettings(): OpenSettings {
  const { address, visit, now, rename } = useRoute();
  const named = settingAt(address);
  const [seen, setSeen] = useState<number | null>(null);
  const [open, setOpen] = useState<ReadonlyArray<SettingId>>([]);

  if (seen !== visit) {
    setSeen(visit);
    if (named !== null) setOpen([...without(open, named), named]);
  }

  useArrival(named, visit, now);

  const toggle = useCallback(
    (id: SettingId, shown: boolean) => {
      setOpen((current) => (shown ? [...without(current, id), id] : without(current, id)));

      const here = now();

      if (!pathOf(here.address).startsWith(SETTINGS_PATH)) return;

      rename(shown ? settingPath(id) : SETTINGS_PATH, here.visit);
    },
    [now, rename, setOpen],
  );

  return useMemo(() => ({ open, toggle }), [open, toggle]);
}
