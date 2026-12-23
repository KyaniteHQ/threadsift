import { useEffect, useEffectEvent, useRef } from "react";

import { settingAt } from "./address.ts";
import type { SettingId } from "./address.ts";
import { useRoute } from "./navigate-context.ts";
import { PANEL_SELECTOR } from "./panel-dom.ts";
import { scrollToTop } from "./reveal.ts";
import { entryId, headingId } from "./setting-ids.ts";
import { useShell } from "./shell-context.ts";

function focusOn(id: string): void {
  const target = document.getElementById(id);

  if (target === null || document.querySelector(PANEL_SELECTOR) !== null) return;

  scrollToTop(target);
  target.focus({ preventScroll: true });
}

export function useSettingArrival(): void {
  const { look } = useShell();
  const { address, visit } = useRoute();
  const left = useRef<SettingId | null>(null);
  const arrived = useRef<number | null>(null);

  const arrive = useEffectEvent((next: number) => {
    const first = arrived.current === null;
    const again = arrived.current === next;
    const open = settingAt(address);
    const previous = left.current;
    arrived.current = next;
    left.current = open;

    if (again || (first && open === null)) return;

    if (open !== null || !look.narrow) focusOn(headingId(open ?? "look"));
    else if (previous !== null) focusOn(entryId(previous));
  });

  useEffect(() => {
    arrive(visit);
  }, [visit]);
}
