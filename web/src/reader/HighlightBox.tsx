import { Popover } from "@base-ui/react/popover";
import { useCallback, useEffect, useId, useMemo, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import { flushSync } from "react-dom";

import type { Highlight } from "../../../src/core/contract/highlight-contract.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { HIGHLIGHTS_TITLE } from "../../../src/core/contract/reader-text.ts";
import { SETTINGS } from "../base/access-text.ts";
import { watchFocus } from "../base/focus-watch.ts";
import { joinedText } from "../base/joined-text.ts";
import { useGuard } from "../base/use-form.ts";
import { AssertiveNote } from "../kit/Alert.tsx";
import { ACTIONS_CLASS, MAIN_BUTTON_CLASS, TEXT_BUTTON_CLASS } from "../kit/button-class.ts";
import { Button } from "../kit/Button.tsx";
import { POPUP_CLASS } from "../kit/popup-class.ts";
import { MarkedQuote } from "../kit/QuoteText.tsx";
import { NOTE_TEXT_CLASS } from "../kit/text-class.ts";
import { useCopyText } from "../kit/use-copy-text.ts";
import { CopyLabel } from "./CopyLabel.tsx";
import { MARK_SELECTOR, firstMarkOf } from "./highlight-ids.ts";
import { BODY_SELECTOR } from "./highlight-target.ts";
import { HighlightNote } from "./HighlightNote.tsx";
import type { HighlightWrites } from "./Highlights.tsx";
import { PROBLEM_CLASS } from "./reader-class.ts";
import { HIGHLIGHT_BOX } from "./reader-text.ts";
import { readerTitle } from "./reader-title.ts";
import { scrollClearOf } from "./scroll-into.ts";
import type { Box, BoxState } from "./use-highlight-box.ts";
import type { KeepDraft } from "./use-selection-draft.ts";

const POSITION_CLASS =
  "z-40 max-md:fixed! max-md:inset-x-0! max-md:transform-none! max-md:top-auto! max-md:bottom-0!";

const WRITING_POSITION_CLASS =
  "z-40 max-md:fixed! max-md:inset-x-0! max-md:transform-none! max-md:top-14! max-md:bottom-auto!";

const PANEL_CLASS = `${POPUP_CLASS} max-w-(--available-width) p-4 max-md:max-h-[50dvh] max-md:w-full max-md:max-w-none max-md:rounded-none max-md:border-x-0 max-md:px-5 max-md:pb-[max(1rem,env(safe-area-inset-bottom))]`;

const COPY_CLASS = `${TEXT_BUTTON_CLASS} -mx-1 justify-center`;

type SavedBox = Extract<Box, { kind: "saved" }>;

function anchorAt(place: HTMLElement | Range, ids: ReadonlyArray<number>) {
  const node = place instanceof Range ? place.commonAncestorContainer : place;
  const element = node instanceof Element ? node : node.parentElement;
  let last = place.getBoundingClientRect();

  return {
    contextElement: element?.closest(BODY_SELECTOR) ?? element ?? document.body,
    getBoundingClientRect: () => {
      const held = place instanceof HTMLElement && place.isConnected ? place : firstMarkOf(ids);
      const rect = (held ?? place).getBoundingClientRect();

      if (rect.width > 0 || rect.height > 0) last = rect;

      return last;
    },
  };
}

function CopyWords({ text }: Readonly<{ text: string }>) {
  const { copy, ...state } = useCopyText(text, NOTHING);

  return (
    <Button className={COPY_CLASS} onClick={copy}>
      <CopyLabel label={SETTINGS.copy} {...state} />
    </Button>
  );
}

function useTabInto(popup: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const enter = (event: KeyboardEvent): void => {
      const inside = popup.current?.contains(document.activeElement) ?? true;

      if (event.key !== "Tab" || event.shiftKey || event.defaultPrevented || inside) return;

      event.preventDefault();
      popup.current?.querySelector("button")?.focus();
    };

    document.addEventListener("keydown", enter);

    return () => {
      document.removeEventListener("keydown", enter);
    };
  }, [popup]);
}

function useWordsInSight(
  popup: RefObject<HTMLElement | null>,
  words: Range | HTMLElement | null,
): void {
  useEffect(() => {
    if (popup.current !== null && words !== null) scrollClearOf(popup.current, words);
  }, [popup, words]);
}

function MarkedWords({
  draft,
  keeping,
  keep,
  popup,
}: Readonly<{
  draft: KeepDraft;
  keeping: boolean;
  keep: HighlightWrites["keep"];
  popup: RefObject<HTMLElement | null>;
}>) {
  const text = draft.range.toString();

  const highlight = useCallback(() => {
    if (!keeping) void keep(draft, false);
  }, [draft, keep, keeping]);

  const note = useCallback(() => {
    if (!keeping) void keep(draft, true);
  }, [draft, keep, keeping]);

  useTabInto(popup);
  useWordsInSight(popup, draft.range);

  return (
    <div className={ACTIONS_CLASS} aria-busy={keeping}>
      <Button className={MAIN_BUTTON_CLASS} blocked={keeping} onClick={highlight}>
        {HIGHLIGHT_BOX.keep}
      </Button>
      <Button className={TEXT_BUTTON_CLASS} blocked={keeping} onClick={note}>
        {HIGHLIGHT_BOX.addNote}
      </Button>
      <CopyWords key={text} text={text} />
    </div>
  );
}

function SavedHighlight({
  highlight,
  box,
  alone,
  write,
  remove,
  focusFirst,
}: Readonly<{
  highlight: Highlight;
  box: SavedBox;
  alone: boolean;
  write: (highlight: Highlight) => void;
  remove: HighlightWrites["remove"];
  focusFirst: () => void;
}>) {
  const { note, selector } = highlight;
  const changed = box.noteChanged === highlight.id;
  const { busy, guard } = useGuard();
  const id = useId();
  const row = useRef<HTMLLIElement>(null);
  const words = useRef<HTMLParagraphElement>(null);
  const described = joinedText(
    [alone ? null : `${id}-words`, note.body === null ? null : `${id}-note`],
    " ",
  );

  const change = useCallback(() => {
    write(highlight);
  }, [highlight, write]);

  const removeIt = useCallback(() => {
    guard(async () => {
      const focus = watchFocus();
      const answer = await remove(highlight, box);

      focus.stop();

      if (!focus.unmoved()) return;
      if (answer === "removed") focusFirst();
      if (answer === "changed") (words.current ?? row.current)?.focus();
    });
  }, [box, focusFirst, guard, highlight, remove]);

  return (
    <li ref={row} className="outline-none" tabIndex={-1}>
      {alone ? null : (
        <blockquote id={`${id}-words`} className="mb-2 font-read text-body leading-ui" dir="auto">
          <MarkedQuote text={selector.exact} />
        </blockquote>
      )}
      {note.body === null ? null : (
        <p
          ref={words}
          id={`${id}-note`}
          className={`pb-2 outline-none ${NOTE_TEXT_CLASS}`}
          dir="auto"
          tabIndex={-1}
        >
          {note.body}
        </p>
      )}
      <AssertiveNote className={PROBLEM_CLASS}>
        {changed ? HIGHLIGHT_BOX.changed : null}
      </AssertiveNote>
      <div className={ACTIONS_CLASS}>
        <Button
          className={TEXT_BUTTON_CLASS}
          aria-describedby={described ?? undefined}
          onClick={change}
        >
          {note.body === null ? HIGHLIGHT_BOX.addNote : HIGHLIGHT_BOX.changeNote}
        </Button>
        <CopyWords text={selector.exact} />
        <Button
          className={TEXT_BUTTON_CLASS}
          aria-describedby={described ?? undefined}
          blocked={busy || changed}
          onClick={removeIt}
        >
          {HIGHLIGHT_BOX.remove}
        </Button>
      </div>
    </li>
  );
}

interface BoxProps {
  readonly state: BoxState;
  readonly item: Item;
  readonly items: ReadonlyArray<Highlight>;
  readonly writes: HighlightWrites;
}

function useSavedRows(
  box: SavedBox,
  { state: { hold, close }, items }: BoxProps,
  popup: RefObject<HTMLElement | null>,
) {
  const { ids } = box;
  const rows = useMemo(() => items.filter(({ id }) => ids.includes(id)), [ids, items]);
  const lost = rows.length === 0 && box.editing === null;

  useEffect(() => {
    if (lost) close();
  }, [close, lost]);

  const focusFirst = useCallback(() => {
    popup.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [popup]);

  const write = useCallback(
    (highlight: Highlight) => {
      hold({ ...box, editing: highlight });
    },
    [box, hold],
  );

  const cancel = useCallback(() => {
    flushSync(() => {
      hold({ ...box, editing: null });
    });
    focusFirst();
  }, [box, focusFirst, hold]);

  return { rows, write, cancel, focusFirst };
}

function SavedWords({
  box,
  popup,
  ...props
}: BoxProps & Readonly<{ box: SavedBox; popup: RefObject<HTMLElement | null> }>) {
  const { rows, write, cancel, focusFirst } = useSavedRows(box, props, popup);
  const { editing, place } = box;

  useWordsInSight(popup, editing === null ? place : null);

  if (editing !== null) {
    return (
      <HighlightNote
        key={editing.id}
        item={props.item}
        highlight={rows.find(({ id }) => id === editing.id) ?? editing}
        unsavedRef={props.state.unsaved}
        noted={props.writes.noted}
        newer={props.writes.newer}
        cancel={cancel}
      />
    );
  }

  return (
    <ul role="list" className="grid gap-5">
      {rows.map((highlight) => (
        <SavedHighlight
          key={highlight.id}
          highlight={highlight}
          box={box}
          alone={rows.length === 1}
          write={write}
          remove={props.writes.remove}
          focusFirst={focusFirst}
        />
      ))}
    </ul>
  );
}

function Float({
  box,
  state: { close, unsaved },
  popup,
  children,
}: Readonly<{
  box: Box;
  state: BoxState;
  popup: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}>) {
  const saved = box.kind === "saved" ? box : null;
  const place = box.kind === "saved" ? box.place : box.draft.range;
  const writing = saved !== null && saved.editing !== null;
  const ids = saved?.ids;
  const anchor = useMemo(() => anchorAt(place, ids ?? []), [ids, place]);

  const change = useCallback(
    (open: boolean, details: Popover.Root.ChangeEventDetails) => {
      if (open) return;

      const onMark =
        details.event.target instanceof Element &&
        details.event.target.closest(MARK_SELECTOR) !== null;

      if (unsaved.current !== null || (details.reason === "outside-press" && onMark)) {
        details.cancel();
        if (details.reason === "escape-key") details.event.preventDefault();
      } else {
        close();
      }
    },
    [close, unsaved],
  );

  const returnFocus = useCallback(() => firstMarkOf(ids ?? []) ?? readerTitle(), [ids]);

  return (
    <Popover.Root open onOpenChange={change}>
      <Popover.Portal>
        <Popover.Positioner
          className={writing ? WRITING_POSITION_CLASS : POSITION_CLASS}
          anchor={anchor}
          align="start"
          sideOffset={8}
          collisionPadding={12}
        >
          <Popover.Popup
            ref={popup}
            className={`${PANEL_CLASS} ${saved === null ? "" : "md:w-panel"} ${writing ? "" : "max-md:border-b-0"}`}
            aria-label={HIGHLIGHTS_TITLE}
            initialFocus={saved !== null}
            finalFocus={saved === null ? false : returnFocus}
          >
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function HighlightBox({ box, ...props }: BoxProps & Readonly<{ box: Box }>) {
  const popup = useRef<HTMLDivElement>(null);

  return (
    <Float key={box.kind} box={box} state={props.state} popup={popup}>
      {box.kind === "marked" ? (
        <MarkedWords
          draft={box.draft}
          keeping={box.keeping}
          keep={props.writes.keep}
          popup={popup}
        />
      ) : (
        <SavedWords box={box} popup={popup} {...props} />
      )}
    </Float>
  );
}
