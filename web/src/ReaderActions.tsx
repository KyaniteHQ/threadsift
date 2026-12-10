import { useCallback } from "react";

import type { Item } from "../../src/core/contract/item-wire.ts";
import { CommentsButton } from "./CommentsButton.tsx";
import { OwnerOnly } from "./database-context.ts";
import { DeleteItem } from "./DeleteItem.tsx";
import { Icon } from "./Icon.tsx";
import { LookPanel } from "./LookPanel.tsx";
import {
  DELETE_LABEL,
  EXPAND_READER,
  HINT_PANE,
  HINT_PANE_CONTENTS,
  MARK_READ,
  MARK_UNREAD,
  OPEN_LABELS,
} from "./reader-text.ts";
import type { SideForm } from "./side-column.ts";
import type { PanelState } from "./use-panel.ts";
import type { ReaderControls } from "./use-reader-controls.ts";
import type { Look } from "./use-root.ts";
import { useTooltipGroup } from "./use-tooltip-group.ts";
import type { Tip } from "./use-tooltip-group.ts";

function ReadIcon({ read }: Readonly<{ read: boolean }>) {
  return (
    <svg
      className={read ? "ic rd-read-ic on" : "ic rd-read-ic"}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12.3l2.7 2.7L16 9.6" />
    </svg>
  );
}

function ExpandReader({ expand }: Readonly<{ expand: () => void }>) {
  return (
    <button
      type="button"
      className="btn rd-act"
      aria-label={EXPAND_READER}
      title={EXPAND_READER}
      onClick={expand}
    >
      <Icon name="expand" className="ic" />
    </button>
  );
}

function OriginalLink({ item, tip }: Readonly<{ item: Item; tip: Tip }>) {
  return (
    <a
      className="btn btn-plain rd-act"
      aria-label={OPEN_LABELS[item.source]}
      {...tip}
      href={item.originalUrl}
      target="_blank"
      rel="noopener noreferrer"
    >
      <span className="rd-act-l">{OPEN_LABELS[item.source]}</span>
      <Icon name="external" className="ic" />
    </a>
  );
}

function MarkRead({
  item,
  toggleRead,
  tipFor,
}: Readonly<{
  item: Item;
  toggleRead: ReaderControls["toggleRead"];
  tipFor: (id: string, label: string) => Tip;
}>) {
  const read = item.readState === "read";
  const label = read ? MARK_UNREAD : MARK_READ;

  const toggle = useCallback(() => {
    toggleRead(item);
  }, [item, toggleRead]);

  return (
    <button
      type="button"
      className="btn rd-act"
      aria-keyshortcuts="M"
      aria-label={label}
      {...tipFor("mark", label)}
      onClick={toggle}
    >
      <ReadIcon read={read} />
      <span className="rd-act-l swap">
        <span className={read ? "swap-off" : undefined}>{MARK_READ}</span>
        <span className={read ? undefined : "swap-off"}>{MARK_UNREAD}</span>
      </span>
    </button>
  );
}

export function ReaderActions({
  item,
  controls,
  look,
  panel,
  side,
}: Readonly<{
  item: Item;
  controls: ReaderControls;
  look: Look;
  panel: PanelState;
  side: SideForm;
}>) {
  const { mode, toggleRead, remove } = controls;
  const comments = side.commentsListed ? null : item.commentCount;
  const { actionTipFor } = useTooltipGroup();

  return (
    <div className="rd-actions">
      {mode === "pane" ? (
        <p className="rd-hint" aria-hidden="true">
          {side.contentsShown ? HINT_PANE_CONTENTS : HINT_PANE}
        </p>
      ) : null}
      {comments === null || comments.shown === 0 ? null : <CommentsButton counts={comments} />}
      <LookPanel key={look.reader} look={look} panel={panel} />
      {mode === "sheet" ? <ExpandReader expand={look.expand} /> : null}
      <OwnerOnly>
        <MarkRead item={item} toggleRead={toggleRead} tipFor={actionTipFor} />
      </OwnerOnly>
      <OriginalLink item={item} tip={actionTipFor("open", OPEN_LABELS[item.source])} />
      <OwnerOnly>
        <DeleteItem item={item} remove={remove} tip={actionTipFor("delete", DELETE_LABEL)} />
      </OwnerOnly>
    </div>
  );
}
