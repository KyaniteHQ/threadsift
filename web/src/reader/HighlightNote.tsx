import { useCallback, useEffect, useId, useRef } from "react";
import type { RefObject } from "react";
import { flushSync } from "react-dom";

import type { NoteView } from "../../../src/core/contract/note-contract.ts";
import { SETTINGS } from "../base/access-text.ts";
import { useEscape, useFocusOnMount } from "../base/use-form.ts";
import { firstMarkOf } from "./highlight-ids.ts";
import type { NotePanel } from "./highlights-context.ts";
import { NoteField, Refusals } from "./NoteBox.tsx";
import { HIGHLIGHT_NOTE, NOTE_KEEP_MINE, NOTE_SAVE, NOTE_USE_NEWER } from "./reader-text.ts";
import { readerTitleOf } from "./reader-title.ts";
import { Act } from "./SelectionActions.tsx";
import { useNote } from "./use-note.ts";
import type { NamedItem } from "./use-note.ts";
import { usePlacedPopover } from "./use-placed-popover.ts";

type At = NotePanel["at"];

function anchorOf(at: At, id: number): At {
  return at instanceof HTMLElement && at.isConnected ? at : (firstMarkOf([id]) ?? at);
}

function useLeave(
  popover: RefObject<HTMLElement | null>,
  anchor: () => At,
  close: () => void,
): () => void {
  return useCallback(() => {
    const box = popover.current;
    const focused = box?.contains(document.activeElement) === true;
    const title = box === null ? null : readerTitleOf(box);

    flushSync(close);

    const from = anchor();

    if (focused) (from instanceof HTMLElement ? from : title)?.focus({ preventScroll: true });
  }, [popover, anchor, close]);
}

export function HighlightNote({
  item,
  highlight: { id, note: read },
  at,
  unsavedRef,
  saved,
  close,
}: Readonly<
  Pick<NotePanel, "highlight" | "at"> & {
    item: NamedItem;
    unsavedRef: RefObject<HTMLElement | null>;
    saved: (itemRevision: number, note: Readonly<NoteView>) => void;
    close: () => void;
  }
>) {
  const field = useRef<HTMLTextAreaElement>(null);
  const label = useId();
  const anchor = useCallback(() => anchorOf(at, id), [at, id]);
  const popover = usePlacedPopover(anchor);
  const leave = useLeave(popover, anchor, close);

  const keep = useCallback(
    (itemRevision: number, note: Readonly<NoteView>): void => {
      saved(itemRevision, note);
      leave();
    },
    [saved, leave],
  );

  const note = useNote(item, read, { field, saved: keep, highlight: id });
  const { newer, dirty, pending } = note;

  useFocusOnMount(field);

  useEffect(() => {
    if (newer !== null && document.activeElement === document.body) {
      field.current?.focus({ preventScroll: true });
    }
  }, [newer]);

  useEffect(() => {
    unsavedRef.current = dirty || pending ? field.current : null;

    return () => {
      unsavedRef.current = null;
    };
  }, [dirty, pending, unsavedRef]);

  useEscape(
    useCallback(() => {
      if (!dirty && !pending) leave();
    }, [dirty, pending, leave]),
    popover,
  );

  const cancel = useCallback((): void => {
    if (!pending) leave();
  }, [pending, leave]);

  return (
    <div ref={popover} popover="manual" className="hl-pop hl-writing">
      <div className="hl-form">
        <label htmlFor={label}>{HIGHLIGHT_NOTE.label}</label>
        <NoteField fieldRef={field} note={note} id={label} />
        <Refusals note={note} />
      </div>
      <div className="hl-acts">
        {newer === null ? (
          <Act off={!note.canSave} press={note.save}>
            {NOTE_SAVE}
          </Act>
        ) : (
          <>
            <Act off={pending} press={note.keepMine}>
              {NOTE_KEEP_MINE}
            </Act>
            <Act off={pending} press={note.takeNewer}>
              {NOTE_USE_NEWER}
            </Act>
          </>
        )}
        <Act off={pending} press={cancel}>
          {SETTINGS.cancel}
        </Act>
      </div>
    </div>
  );
}
