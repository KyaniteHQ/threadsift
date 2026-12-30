import { useCallback, useState } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { SETTINGS } from "../base/access-text.ts";
import { SettledAnnouncement } from "../kit/SettledAnnouncement.tsx";
import { useCopyText } from "../kit/use-copy-text.ts";
import { useHighlights } from "./highlights-context.ts";
import type { Panel } from "./highlights-context.ts";
import { COPY_FAILED, HIGHLIGHT_LABEL, HIGHLIGHT_NOTE } from "./reader-text.ts";

function copyLabel(copied: boolean, failed: boolean): string {
  if (copied) return SETTINGS.copied;

  return failed ? COPY_FAILED : SETTINGS.copy;
}

export function Act({
  off,
  press,
  children,
}: Readonly<{ off: boolean; press: () => void; children: string }>) {
  return (
    <button type="button" className="hl-act" aria-disabled={off || undefined} onClick={press}>
      {children}
    </button>
  );
}

export function CopyAction({ text }: Readonly<{ text: string }>) {
  const { copied, announcement, failed, copy } = useCopyText(text, NOTHING);

  return (
    <>
      <button type="button" className="hl-act hl-copy" onClick={copy}>
        {copyLabel(copied, failed)}
      </button>
      <SettledAnnouncement text={failed ? COPY_FAILED : announcement} />
    </>
  );
}

export function SelectionActions({
  draft,
}: Readonly<Pick<Extract<Panel, { kind: "keep" }>, "draft">>) {
  const { keep } = useHighlights();
  const [keeping, setKeeping] = useState<typeof draft | null>(null);
  const text = draft.range.toString();
  const busy = keeping === draft;

  const highlight = useCallback((): void => {
    if (!busy) void keep(draft, false);
  }, [busy, draft, keep]);

  const note = useCallback((): void => {
    if (busy) return;

    setKeeping(draft);
    void keep(draft, true).finally(() => {
      setKeeping(null);
    });
  }, [busy, draft, keep]);

  return (
    <div className="hl-acts" aria-busy={busy || undefined}>
      <Act off={busy} press={highlight}>
        {HIGHLIGHT_LABEL}
      </Act>
      <Act off={busy} press={note}>
        {HIGHLIGHT_NOTE.add}
      </Act>
      <CopyAction key={text} text={text} />
    </div>
  );
}
