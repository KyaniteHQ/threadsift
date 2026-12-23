import { createContext, use, useEffect, useMemo, useState } from "react";

import type { SettingId } from "./address.ts";
import { provided } from "./provided.ts";
import type { Exception } from "./setting-exceptions.ts";

export type Report = (id: SettingId, exception: Exception | null) => void;

interface SettingsView {
  readonly shownId: SettingId | null;
  readonly report: Report;
}

export const SettingsViewContext = createContext<SettingsView | null>(null);

interface Setting {
  readonly id: SettingId;
  readonly shown: boolean;
  readonly report: Report;
}

export const SettingContext = createContext<Setting | null>(null);

export function useSettingOf(id: SettingId): Setting {
  const { shownId, report } = provided(use(SettingsViewContext), "useSettingOf");
  const shown = id === shownId;

  return useMemo(() => ({ id, shown, report }), [id, shown, report]);
}

export function useInSetting(): boolean {
  return use(SettingContext) !== null;
}

export function useSettingShown(): boolean {
  return use(SettingContext)?.shown ?? true;
}

export function useException(exception: Exception | null): void {
  const { id, report } = provided(use(SettingContext), "useException");

  useEffect(() => {
    report(id, exception);

    return () => {
      report(id, null);
    };
  }, [exception, id, report]);
}

export function useOpenWhileShown() {
  const shown = useSettingShown();
  const [open, setOpen] = useState(false);

  if (open && !shown) setOpen(false);

  return [open && shown, setOpen] as const;
}

export function useSilenced(text: string | null): boolean {
  const shown = useSettingShown();
  const [silenced, setSilenced] = useState<string | null>(null);

  if (!shown && silenced !== text) setSilenced(text);

  if (shown && silenced !== null && silenced !== text) setSilenced(null);

  return text !== null && silenced === text;
}
