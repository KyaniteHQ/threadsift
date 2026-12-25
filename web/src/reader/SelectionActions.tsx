import { useCallback } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { SETTINGS } from "../base/access-text.ts";
import { COPY_FAILED, HIGHLIGHT_LABEL } from "../data/reader-text.ts";
import { SettledAnnouncement } from "../kit/SettledAnnouncement.tsx";
import { useCopyText } from "../kit/use-copy-text.ts";
import { useHighlights } from "./highlights-context.ts";
import type { Panel } from "./highlights-context.ts";

function copyLabel(copied: boolean, failed: boolean): string {
  if (copied) return SETTINGS.copied;

  return failed ? COPY_FAILED : SETTINGS.copy;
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
  const text = draft.range.toString();

  const highlight = useCallback((): void => {
    keep(draft);
  }, [draft, keep]);

  return (
    <div className="hl-acts">
      <button type="button" className="hl-act" onClick={highlight}>
        {HIGHLIGHT_LABEL}
      </button>
      <CopyAction key={text} text={text} />
    </div>
  );
}
