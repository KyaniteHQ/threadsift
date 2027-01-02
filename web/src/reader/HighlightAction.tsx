import { use, useCallback, useId, useLayoutEffect, useMemo, useRef } from "react";
import type { ReactNode, SyntheticEvent } from "react";

import type { Highlight } from "../../../src/core/contract/highlight-contract.ts";
import { watchFocus } from "../base/focus-watch.ts";
import { UNKNOWN_LANGUAGE } from "../base/language.ts";
import { AssertiveNote } from "../kit/Alert.tsx";
import { QuoteText } from "../kit/QuoteText.tsx";
import { copiedHighlight } from "./copied-highlight.ts";
import { firstMarkOf, markIds } from "./highlight-ids.ts";
import { LIST_KEY } from "./highlight-target.ts";
import { PanelContext, useHighlights } from "./highlights-context.ts";
import type { BoxPanel, Removal, RemovePanel } from "./highlights-context.ts";
import {
  ELLIPSIS,
  HIGHLIGHT_NOTE,
  REMOVE_GROUP,
  REMOVE_LABEL,
  contextTail,
  named,
  quoteEnds,
} from "./reader-text.ts";
import { readerTitleOf } from "./reader-title.ts";
import { neighbourOf } from "./remove-and-refocus.ts";
import { Act, CopyAction, SelectionActions } from "./SelectionActions.tsx";
import { exactSelector } from "./use-exact-quotes.ts";
import { usePlacedPopover } from "./use-placed-popover.ts";

function carries(mark: HTMLElement, left: ReadonlyArray<number>): boolean {
  return markIds(mark).some((id) => left.includes(id));
}

function placeAfterRemove(
  { anchor, ids }: Readonly<RemovePanel>,
  removed: number | null,
): HTMLElement | null {
  const left = ids.filter((id) => id !== removed);

  return anchor.isConnected && (removed === null || carries(anchor, left))
    ? anchor
    : firstMarkOf(left);
}

function RemoveButton({
  panel,
  highlight,
  label,
  described,
  children,
}: Readonly<{
  panel: RemovePanel;
  highlight: Highlight;
  label?: string;
  described: string | undefined;
  children: string;
}>) {
  const { remove } = useHighlights();
  const off = panel.noteChanged !== undefined;
  const button = useRef<HTMLButtonElement>(null);

  const removeIt = useCallback((): void => {
    const title = button.current === null ? null : readerTitleOf(button.current);
    const neighbour = panel.key === LIST_KEY ? neighbourOf(panel.anchor) : null;
    const focus = watchFocus();

    const refocus = (answer: Removal): void => {
      if (answer === "changed" || !focus.unmoved()) return;

      const place = placeAfterRemove(panel, answer === "removed" ? highlight.id : null);

      (place ?? neighbour ?? title)?.focus({ preventScroll: true });
    };

    void remove(highlight, panel).then(refocus).finally(focus.stop);
  }, [remove, panel, highlight]);

  return (
    <Act ref={button} off={off} press={removeIt} aria-label={label} aria-describedby={described}>
      {children}
    </Act>
  );
}

function noteIdOf({ id, note }: Readonly<Highlight>): string | undefined {
  return note.body === null ? undefined : `hl-note-${String(id)}`;
}

function NoteText({ highlight }: Readonly<{ highlight: Highlight }>) {
  const { note } = highlight;

  return note.body === null ? null : (
    <p
      id={noteIdOf(highlight)}
      className="nt-text hl-note"
      dir="auto"
      lang={UNKNOWN_LANGUAGE}
      tabIndex={-1}
    >
      {note.body}
    </p>
  );
}

function NoteButton({
  panel,
  highlight,
  quote,
  described,
}: Readonly<{
  panel: RemovePanel;
  highlight: Highlight;
  quote?: string;
  described: string | undefined;
}>) {
  const { open } = useHighlights();
  const label = highlight.note.body === null ? HIGHLIGHT_NOTE.add : HIGHLIGHT_NOTE.change;

  const write = useCallback((): void => {
    open({ kind: "note", highlight, at: panel.anchor });
  }, [open, highlight, panel]);

  return (
    <Act
      off={false}
      press={write}
      className="hl-act hl-edit"
      aria-label={quote === undefined ? undefined : named(label, quote)}
      aria-describedby={described}
    >
      {label}
    </Act>
  );
}

function RowPart({
  id,
  className,
  whole,
  children,
}: Readonly<{ id: string; className?: string; whole: string | null; children: ReactNode }>) {
  return whole === null ? (
    <span id={id} className={className}>
      {children}
    </span>
  ) : (
    <>
      <span id={id} className="vh">
        <QuoteText text={whole} />
      </span>
      <span className={className} aria-hidden="true">
        {children}
      </span>
    </>
  );
}

function RemoveRow({ panel, highlight }: Readonly<{ panel: RemovePanel; highlight: Highlight }>) {
  const { quoteLanguage, exactQuote } = useHighlights();
  const { exact, prefix, suffix } = exactSelector(exactQuote, highlight);
  const { head, tail } = quoteEnds(exact);
  const before = contextTail(prefix);
  const id = useId();
  const parts = [`${id}-before`, `${id}-quote`, `${id}-after`] as const;
  const described = [...parts, noteIdOf(highlight) ?? []].flat().join(" ");

  return (
    <li className="hl-pop-row">
      <span className="hl-quote" dir="auto" lang={quoteLanguage(highlight)}>
        <span>
          <RowPart id={parts[0]} whole={before === prefix ? null : prefix}>
            <QuoteText text={before} />
          </RowPart>
          <RowPart id={parts[1]} className="hl-exact" whole={tail === null ? null : exact}>
            <QuoteText text={head} />
            {tail === null ? null : (
              <>
                {ELLIPSIS}
                <QuoteText text={tail} />
              </>
            )}
          </RowPart>
          <span id={parts[2]}>
            <QuoteText text={suffix} />
          </span>
        </span>
      </span>
      <RemoveButton
        panel={panel}
        highlight={highlight}
        label={named(REMOVE_GROUP, exact)}
        described={described}
      >
        {REMOVE_LABEL}
      </RemoveButton>
      <NoteText highlight={highlight} />
      <NoteButton panel={panel} highlight={highlight} quote={exact} described={described} />
    </li>
  );
}

function RemoveAction({
  panel,
  rows,
}: Readonly<{ panel: RemovePanel; rows: ReadonlyArray<Highlight> }>) {
  const [only] = rows;
  const read = useCallback(() => (only === undefined ? "" : copiedHighlight(only)), [only]);

  if (rows.length > 1) {
    return (
      <ul role="list" className="hl-pop-list">
        {rows.map((highlight) => (
          <RemoveRow key={highlight.id} panel={panel} highlight={highlight} />
        ))}
      </ul>
    );
  }

  return only === undefined ? null : (
    <>
      <NoteText highlight={only} />
      <div className="hl-acts">
        <NoteButton panel={panel} highlight={only} described={noteIdOf(only)} />
        <RemoveButton panel={panel} highlight={only} described={noteIdOf(only)}>
          {REMOVE_GROUP}
        </RemoveButton>
        <CopyAction read={read} />
      </div>
    </>
  );
}

const NO_ROWS: ReadonlyArray<Highlight> = [];

function useBox(panel: Readonly<BoxPanel>) {
  const popover = usePlacedPopover(
    useCallback(() => (panel.kind === "keep" ? panel.draft.range : panel.anchor), [panel]),
  );

  useLayoutEffect(() => {
    if (panel.kind === "keep") return;

    const find = (selector: string) => popover.current?.querySelector<HTMLElement>(selector);

    if (panel.noteChanged !== undefined) {
      (find(`#hl-note-${String(panel.noteChanged)}`) ?? find(".hl-said"))?.focus();
    } else if (panel.viaKeyboard) {
      find(".hl-note, button")?.focus();
    }
  }, [panel, popover]);

  return popover;
}

function Popover({ panel }: Readonly<{ panel: BoxPanel }>) {
  const { dismiss, items } = useHighlights();

  const rows = useMemo(
    () => (panel.kind === "remove" ? items.filter(({ id }) => panel.ids.includes(id)) : NO_ROWS),
    [items, panel],
  );

  const lost = panel.kind === "remove" && rows.length === 0;

  useLayoutEffect(() => {
    if (panel.kind === "remove" && (rows.length === 0 || !panel.anchor.isConnected)) dismiss();
  }, [panel, rows, dismiss]);

  const popover = useBox(panel);

  const closed = useCallback(
    (event: SyntheticEvent<HTMLDivElement>): void => {
      if (!event.currentTarget.matches(":popover-open")) dismiss();
    },
    [dismiss],
  );

  if (lost) return null;

  return (
    <div ref={popover} popover="auto" className="hl-pop" onToggle={closed}>
      {panel.kind === "keep" ? (
        <SelectionActions draft={panel.draft} />
      ) : (
        <>
          {panel.noteChanged === undefined ? null : (
            <div className="hl-said" tabIndex={-1}>
              <AssertiveNote>{HIGHLIGHT_NOTE.changed}</AssertiveNote>
            </div>
          )}
          <RemoveAction panel={panel} rows={rows} />
        </>
      )}
    </div>
  );
}

export function HighlightAction({ targetKey }: Readonly<{ targetKey: string }>) {
  const panel = use(PanelContext);

  return panel?.key === targetKey ? <Popover panel={panel} /> : null;
}
