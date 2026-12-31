import { useCallback, useState } from "react";

import { useSilenced } from "../base/setting-context.ts";
import { useAfter } from "../base/use-form.ts";
import { ANNOUNCE_SETTLE_MS } from "./use-announcement.ts";

function useSettled(text: string | null, active: boolean): string {
  const [settled, setSettled] = useState("");

  const settle = useCallback(() => {
    if (text !== null) setSettled(text);
  }, [text]);

  if (!active && text !== null && settled !== text) setSettled(text);

  useAfter(active && text !== null && settled !== text, ANNOUNCE_SETTLE_MS, settle);

  return settled;
}

export function SettledAnnouncement({
  text,
  active = true,
}: Readonly<{ text: string | null; active?: boolean }>) {
  const settled = useSettled(text, active);
  const silenced = useSilenced(settled);

  return <output className="sr-only">{silenced ? null : settled}</output>;
}
