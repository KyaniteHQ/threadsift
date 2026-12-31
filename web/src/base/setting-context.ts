import { createContext, use, useState } from "react";

import type { SettingId } from "./address.ts";

interface Setting {
  readonly id: SettingId;
  readonly shown: boolean;
}

export const SettingContext = createContext<Setting | null>(null);

export function useSettingShown(): boolean {
  return use(SettingContext)?.shown ?? true;
}

export function useSilenced(text: string | null): boolean {
  const shown = useSettingShown();
  const [silenced, setSilenced] = useState<string | null>(null);

  if (!shown && silenced !== text) setSilenced(text);

  if (shown && silenced !== null && silenced !== text) setSilenced(null);

  return text !== null && silenced === text;
}
