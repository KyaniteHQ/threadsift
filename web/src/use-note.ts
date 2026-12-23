import { useCallback, useEffect, useEffectEvent, useReducer, useRef, useState } from "react";
import type { Dispatch, RefObject } from "react";

import type { NoteView } from "../../src/core/contract/note-contract.ts";
import { useLoadedDatabase } from "./database-context.ts";
import type { OldCopy } from "./draft-memory.ts";
import { keepDraft, recoverDraft } from "./note-draft.ts";
import type { NoteDraft } from "./note-draft.ts";
import { forgetUnanswered, openSave, runningSave, sendNote } from "./note-saves.ts";
import { noteFlags, noteReducer, noteStart, sendRevision } from "./note-state.ts";
import type { NoteAction, NoteState } from "./note-state.ts";

interface NoteHooks {
  readonly field: RefObject<HTMLTextAreaElement | null>;
  readonly saved: (itemRevision: number) => void;
}

function useSend(
  itemId: number,
  draft: string,
  dispatch: Dispatch<NoteAction>,
  { field, saved }: Readonly<NoteHooks>,
) {
  const database = useLoadedDatabase();

  const follow = useCallback(
    async (sent: Readonly<NoteDraft>, resolving: boolean): Promise<void> => {
      const answer = await runningSave(database, itemId);

      dispatch({ kind: "answer", answer, sent });

      if (answer?.kind !== "saved") return;

      saved(answer.itemRevision);
      if (resolving) field.current?.focus();
    },
    [database, dispatch, field, itemId, saved],
  );

  const resume = useEffectEvent(() => {
    const open = openSave(database, itemId);

    if (open?.running === true) void follow({ body: open.body, revision: open.revision }, false);
  });

  useEffect(() => {
    resume();
  }, []);

  return useCallback(
    async (revision: number, resolving: boolean): Promise<void> => {
      if (runningSave(database, itemId) !== null) return;

      const sent = { body: draft, revision };

      dispatch({ kind: "send" });
      sendNote(database, itemId, sent);
      await follow(sent, resolving);
    },
    [itemId, draft, dispatch, follow, database],
  );
}

function view(state: Readonly<NoteState>) {
  const { dirty, tooLong, pending, canSave } = noteFlags(state);

  return {
    draft: state.draft,
    newer: state.newer,
    pending,
    failed: state.attempt === "failed",
    refused: state.attempt === "restoring",
    replaced: state.attempt === "replaced",
    justSaved: state.attempt === "saved" && !dirty,
    tooLong,
    canSave,
    dirty,
    bare: state.draft === "" && (state.saved.body ?? "") === "",
  };
}

function useKeptDraft(
  itemId: number,
  { saved, draft }: Readonly<NoteState>,
  dirty: boolean,
  { held, old }: Readonly<{ held: boolean; old: OldCopy | null }>,
): boolean {
  const database = useLoadedDatabase();
  const { revision } = saved;
  const replaces = useRef(old);
  const [onlyHere, setOnlyHere] = useState(held);

  useEffect(() => {
    const text = dirty ? { body: draft, revision } : null;

    setOnlyHere(keepDraft(database, itemId, text, replaces.current) === "held");
    replaces.current = null;
  }, [database, itemId, dirty, draft, revision]);

  return onlyHere;
}

function useAdoptRead(read: Readonly<NoteView>, dispatch: Dispatch<NoteAction>): void {
  const [seen, setSeen] = useState(read);

  if (seen !== read) {
    setSeen(read);
    dispatch({ kind: "read", note: read });
  }
}

function useNoteState(itemId: number, read: Readonly<NoteView>) {
  const database = useLoadedDatabase();
  const [recovery] = useState(() => recoverDraft(database, itemId));
  const [state, dispatch] = useReducer(noteReducer, read, (note) =>
    noteStart(note, recovery.draft, openSave(database, itemId)),
  );
  const { unanswered } = state;

  useAdoptRead(read, dispatch);

  useEffect(() => {
    if (unanswered === null) forgetUnanswered(database, itemId);
  }, [database, itemId, unanswered]);

  return { recovery, state, dispatch };
}

export function useNote(itemId: number, read: Readonly<NoteView>, hooks: Readonly<NoteHooks>) {
  const { field } = hooks;
  const { recovery, state, dispatch } = useNoteState(itemId, read);
  const send = useSend(itemId, state.draft, dispatch, hooks);
  const shown = view(state);
  const { newer } = state;
  const revision = sendRevision(state);
  const onlyHere = useKeptDraft(itemId, state, shown.dirty || shown.pending, recovery);

  const save = useCallback(() => {
    if (shown.canSave) void send(revision, false);
  }, [shown.canSave, send, revision]);

  const keepMine = useCallback(() => {
    if (newer !== null && !shown.tooLong) void send(newer.revision, true);
  }, [newer, shown.tooLong, send]);

  const takeNewer = useCallback(() => {
    if (shown.pending) return;

    dispatch({ kind: "take-newer" });
    field.current?.focus();
  }, [shown.pending, field, dispatch]);

  const edit = useCallback(
    (text: string) => {
      dispatch({ kind: "type", text });
    },
    [dispatch],
  );

  return { ...shown, onlyHere, edit, save, keepMine, takeNewer };
}
