import { useCallback, useEffect, useId, useRef } from "react";
import type { ChangeEvent, KeyboardEvent, RefObject } from "react";

import type { NoteView } from "../../src/core/contract/note-contract.ts";
import { NOTE_TITLE } from "../../src/core/contract/reader-text.ts";
import { AssertiveNote } from "./Alert.tsx";
import { useNoteArrival } from "./place-arrival.ts";
import { SHORTCUTS } from "./reader-shortcuts.ts";
import {
  NOTE_CHANGED,
  NOTE_FAILED,
  NOTE_KEEP_MINE,
  NOTE_KEYS,
  NOTE_NEWER_EMPTY,
  NOTE_NEWER_LABEL,
  NOTE_REPLACED,
  NOTE_RESTORING,
  NOTE_SAVE,
  NOTE_SAVED,
  NOTE_TOO_LONG,
  NOTE_USE_NEWER,
} from "./reader-text.ts";
import { SettledAnnouncement } from "./SettledAnnouncement.tsx";
import { useNote } from "./use-note.ts";

function Newer({
  note,
  pending,
  keepMine,
  takeNewer,
}: Readonly<{
  note: NoteView;
  pending: boolean;
  keepMine: () => void;
  takeNewer: () => void;
}>) {
  return (
    <div className="nt-newer">
      <p className="nt-msg">{NOTE_CHANGED}</p>
      <blockquote className="nt-text" dir="auto" aria-label={NOTE_NEWER_LABEL}>
        {note.body ?? <span className="nt-msg">{NOTE_NEWER_EMPTY}</span>}
      </blockquote>
      <div className="nt-acts">
        <button type="button" className="btn btn-acc" aria-disabled={pending} onClick={keepMine}>
          {NOTE_KEEP_MINE}
        </button>
        <button type="button" className="btn" aria-disabled={pending} onClick={takeNewer}>
          {NOTE_USE_NEWER}
        </button>
      </div>
    </div>
  );
}

function Refusals({
  failed,
  held,
  replaced,
  tooLong,
  newer,
  pending,
  keepMine,
  takeNewer,
}: Readonly<{
  failed: boolean;
  held: boolean;
  replaced: boolean;
  tooLong: boolean;
  newer: NoteView | null;
  pending: boolean;
  keepMine: () => void;
  takeNewer: () => void;
}>) {
  return (
    <>
      <AssertiveNote className="nt-msg">{failed ? NOTE_FAILED : null}</AssertiveNote>
      <AssertiveNote className="nt-msg">{held ? NOTE_RESTORING : null}</AssertiveNote>
      <AssertiveNote className="nt-msg">{replaced ? NOTE_REPLACED : null}</AssertiveNote>
      <AssertiveNote className="nt-msg">{tooLong ? NOTE_TOO_LONG : null}</AssertiveNote>
      <AssertiveNote as="div">
        {newer === null ? null : (
          <Newer note={newer} pending={pending} keepMine={keepMine} takeNewer={takeNewer} />
        )}
      </AssertiveNote>
    </>
  );
}

function useKeys(save: () => void) {
  return useCallback(
    (event: KeyboardEvent<HTMLTextAreaElement>): void => {
      if (event.defaultPrevented) return;

      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        save();
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.currentTarget.blur();
      }
    },
    [save],
  );
}

function Actions({
  offered,
  canSave,
  justSaved,
  keys,
  save,
}: Readonly<{
  offered: boolean;
  canSave: boolean;
  justSaved: boolean;
  keys: string;
  save: () => void;
}>) {
  return (
    <div className="nt-acts">
      {offered ? (
        <button type="button" className="btn btn-acc" aria-disabled={!canSave} onClick={save}>
          {NOTE_SAVE}
        </button>
      ) : null}
      {justSaved ? (
        <span className="nt-msg" aria-hidden="true">
          {NOTE_SAVED}
        </span>
      ) : null}
      <SettledAnnouncement text={justSaved ? NOTE_SAVED : ""} />
      {offered ? (
        <span id={keys} className="nt-msg nt-keys">
          {NOTE_KEYS}
        </span>
      ) : null}
    </div>
  );
}

function useSaveButton(
  { canSave, save }: Readonly<{ canSave: boolean; save: () => void }>,
  offered: boolean,
  field: RefObject<HTMLTextAreaElement | null>,
): () => void {
  const pressed = useRef(false);
  const wasOffered = useRef(offered);

  useEffect(() => {
    const withdrawn = wasOffered.current && !offered;
    wasOffered.current = offered;

    if (!withdrawn) return;

    const fromButton = pressed.current;
    pressed.current = false;

    if (fromButton && document.activeElement === document.body) {
      field.current?.focus({ preventScroll: true });
    }
  }, [offered, field]);

  return useCallback(() => {
    pressed.current = canSave;
    save();
  }, [canSave, save]);
}

function useNoteField(
  field: RefObject<HTMLTextAreaElement | null>,
  { edit, save }: Readonly<{ edit: (text: string) => void; save: () => void }>,
) {
  const press = useKeys(save);

  useNoteArrival(field);

  const change = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>): void => {
      edit(event.currentTarget.value);
    },
    [edit],
  );

  return { change, press };
}

function useNoteBox({
  itemId,
  read,
  saved,
}: Readonly<{ itemId: number; read: NoteView; saved: (itemRevision: number) => void }>) {
  const field = useRef<HTMLTextAreaElement>(null);
  const note = useNote(itemId, read, { field, saved });
  const offered = note.dirty && !note.pending && !note.replaced;
  const { change, press } = useNoteField(field, note);
  const saveFromButton = useSaveButton(note, offered, field);

  return { field, note, offered, change, press, saveFromButton };
}

export function NoteBox(
  props: Readonly<{ itemId: number; read: NoteView; saved: (itemRevision: number) => void }>,
) {
  const heading = useId();
  const keys = useId();
  const { field, note, offered, change, press, saveFromButton } = useNoteBox(props);

  return (
    <section className="rd-nt">
      <h3 id={heading} className="rd-h">
        {NOTE_TITLE}
      </h3>
      <textarea
        ref={field}
        className="nt-field"
        dir="auto"
        aria-labelledby={heading}
        aria-describedby={offered ? keys : undefined}
        aria-keyshortcuts={`${SHORTCUTS.note} Control+Enter Meta+Enter`}
        data-quiet={note.bare ? "" : undefined}
        rows={1}
        value={note.draft}
        onChange={change}
        onKeyDown={press}
      />
      <Actions
        offered={offered}
        canSave={note.canSave}
        justSaved={note.justSaved}
        keys={keys}
        save={saveFromButton}
      />
      <Refusals
        failed={note.failed}
        held={note.held}
        replaced={note.replaced}
        tooLong={note.tooLong}
        newer={note.newer}
        pending={note.pending}
        keepMine={note.keepMine}
        takeNewer={note.takeNewer}
      />
    </section>
  );
}
