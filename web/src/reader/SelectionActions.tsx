import { useCallback, useState } from "react";
import type { ComponentProps } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { STORED_PICTURE_TEXT } from "../../../src/core/contract/reader-url.ts";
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
  className = "hl-act",
  ...own
}: Readonly<
  Pick<
    ComponentProps<"button">,
    "ref" | "className" | "aria-label" | "aria-describedby" | "children"
  > & { off: boolean; press: () => void }
>) {
  return (
    <button
      {...own}
      type="button"
      className={className}
      aria-disabled={off || undefined}
      onClick={off ? undefined : press}
    />
  );
}

export function CopyAction({ read }: Readonly<{ read: () => string }>) {
  const words = useCallback(() => read().replaceAll(STORED_PICTURE_TEXT, ""), [read]);
  const { copied, announcement, failed, copy } = useCopyText(words, NOTHING);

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
  const text = draft.selector.exact;
  const busy = keeping === draft;
  const read = useCallback(() => draft.copied, [draft]);

  const highlight = useCallback((): void => {
    void keep(draft, false);
  }, [draft, keep]);

  const note = useCallback((): void => {
    setKeeping(draft);
    void keep(draft, true).finally(() => {
      setKeeping(null);
    });
  }, [draft, keep]);

  return (
    <div className="hl-acts" aria-busy={busy || undefined}>
      <Act off={busy} press={highlight}>
        {HIGHLIGHT_LABEL}
      </Act>
      <Act off={busy} press={note}>
        {HIGHLIGHT_NOTE.add}
      </Act>
      <CopyAction key={text} read={read} />
    </div>
  );
}
