import { useCallback, useEffect, useId, useRef } from "react";
import type { ChangeEvent, ComponentProps, RefObject } from "react";

import type { NoteView } from "../../../src/core/contract/note-contract.ts";
import { NOTE_TITLE } from "../../../src/core/contract/reader-text.ts";
import { blurOnEscape } from "../base/blur-on-escape.ts";
import { UNKNOWN_LANGUAGE } from "../base/language.ts";
import { AssertiveNote } from "../kit/Alert.tsx";
import { SettledAnnouncement } from "../kit/SettledAnnouncement.tsx";
import {
  NOTE_CHANGED,
  NOTE_FAILED,
  NOTE_GONE,
  NOTE_KEEP_MINE,
  NOTE_NEWER_EMPTY,
  NOTE_NEWER_LABEL,
  NOTE_PLACEHOLDER,
  NOTE_REPLACED,
  NOTE_RESTORING,
  NOTE_SAVE,
  NOTE_SAVED,
  NOTE_TOO_LONG,
  NOTE_USE_NEWER,
} from "./reader-text.ts";
import { useNote } from "./use-note.ts";
import type { NamedItem } from "./use-note.ts";

type NoteEdit = Readonly<ReturnType<typeof useNote>>;

function Newer({
  note,
  pending,
  tooLong,
  keepMine,
  takeNewer,
}: Readonly<{ note: NoteView }> &
  Pick<NoteEdit, "pending" | "tooLong" | "keepMine" | "takeNewer">) {
  return (
    <div className="nt-newer">
      <p className="nt-msg">{NOTE_CHANGED}</p>
      <blockquote
        className="nt-text"
        dir="auto"
        lang={note.body === null ? undefined : UNKNOWN_LANGUAGE}
        aria-label={NOTE_NEWER_LABEL}
      >
        {note.body ?? <span className="nt-msg">{NOTE_NEWER_EMPTY}</span>}
      </blockquote>
      <div className="nt-acts">
        <button
          type="button"
          className="btn btn-acc"
          aria-disabled={pending || tooLong}
          onClick={keepMine}
        >
          {NOTE_KEEP_MINE}
        </button>
        <button type="button" className="btn" aria-disabled={pending} onClick={takeNewer}>
          {NOTE_USE_NEWER}
        </button>
      </div>
    </div>
  );
}

export function Refusals({ note }: Readonly<{ note: NoteEdit }>) {
  const { failed, refused, replaced, gone, tooLong, newer, pending, keepMine, takeNewer } = note;

  return (
    <>
      <AssertiveNote className="nt-msg">{failed ? NOTE_FAILED : null}</AssertiveNote>
      <AssertiveNote className="nt-msg">{refused ? NOTE_RESTORING : null}</AssertiveNote>
      <AssertiveNote className="nt-msg">{replaced ? NOTE_REPLACED : null}</AssertiveNote>
      <AssertiveNote className="nt-msg">{gone ? NOTE_GONE : null}</AssertiveNote>
      <AssertiveNote className="nt-msg">{tooLong ? NOTE_TOO_LONG : null}</AssertiveNote>
      <AssertiveNote as="div">
        {newer === null ? null : (
          <Newer
            note={newer}
            pending={pending}
            tooLong={tooLong}
            keepMine={keepMine}
            takeNewer={takeNewer}
          />
        )}
      </AssertiveNote>
    </>
  );
}

function Actions({
  offered,
  canSave,
  justSaved,
  save,
}: Readonly<{
  offered: boolean;
  canSave: boolean;
  justSaved: boolean;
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
    </div>
  );
}

function useSaveButton(
  { canSave, save }: Pick<NoteEdit, "canSave" | "save">,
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

export function NoteField({
  fieldRef,
  note: { draft, pending, edit },
  ...own
}: Readonly<
  Pick<ComponentProps<"textarea">, "id" | "aria-labelledby" | "onKeyDown"> & {
    fieldRef: RefObject<HTMLTextAreaElement | null>;
    note: NoteEdit;
  }
>) {
  const change = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>): void => {
      edit(event.currentTarget.value);
    },
    [edit],
  );

  return (
    <textarea
      {...own}
      ref={fieldRef}
      className="nt-field"
      dir="auto"
      lang={UNKNOWN_LANGUAGE}
      placeholder={NOTE_PLACEHOLDER}
      value={draft}
      readOnly={pending}
      onChange={change}
    />
  );
}

function useNoteBox({
  item,
  read,
  saved,
}: Readonly<{ item: NamedItem; read: NoteView; saved: (itemRevision: number) => void }>) {
  const field = useRef<HTMLTextAreaElement>(null);
  const note = useNote(item, read, { field, saved });
  const offered = note.dirty && !note.pending && !note.replaced;
  const saveFromButton = useSaveButton(note, offered, field);

  return { field, note, offered, saveFromButton };
}

export function NoteBox(props: Parameters<typeof useNoteBox>[0]) {
  const heading = useId();
  const { field, note, offered, saveFromButton } = useNoteBox(props);

  return (
    <section className="rd-nt">
      <h2 id={heading} tabIndex={-1} className="rd-h">
        {NOTE_TITLE}
      </h2>
      <NoteField fieldRef={field} note={note} aria-labelledby={heading} onKeyDown={blurOnEscape} />
      <Actions
        offered={offered}
        canSave={note.canSave}
        justSaved={note.justSaved}
        save={saveFromButton}
      />
      <Refusals note={note} />
    </section>
  );
}
