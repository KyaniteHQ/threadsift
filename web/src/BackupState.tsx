import { useState } from "react";

import { Icon } from "./Icon.tsx";
import { useSettled } from "./SettledAnnouncement.tsx";

export function BackupState({
  text,
  working,
  settle = false,
}: Readonly<{ text: string | null; working: boolean; settle?: boolean }>) {
  const [initial, setInitial] = useState({ text, changed: false });
  if (!initial.changed && text !== initial.text) setInitial({ text, changed: true });
  const current = initial.changed ? text : null;
  const settled = useSettled(settle ? current : "", true);
  return (
    <>
      {working || text !== null ? (
        <span className="bk-state">
          {working ? <Icon name="spin" className="ic ic-s spin" /> : null}
          {text}
        </span>
      ) : null}
      <output className="vh">{settle ? (settled === current ? current : null) : current}</output>
    </>
  );
}
