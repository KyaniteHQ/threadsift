import { useCallback, useEffect, useEffectEvent, useReducer, useRef, useState } from "react";
import type { Dispatch, RefObject } from "react";

import type { NoteView } from "../../../src/core/contract/note-contract.ts";
import { watchFocus } from "../base/focus-watch.ts";
import { useLoadedDatabase } from "../data/database-context.ts";
import { dropHeldText } from "../data/note-drafts.ts";
import type { NoteAnswer } from "../data/save-memory.ts";
import { keepDraft, recoverDraft } from "./note-draft.ts";
import type { NoteDraft, Recovery } from "./note-draft.ts";
import { forgetUnanswered, openSave, sendNote } from "./note-saves.ts";
import { noteFlags, noteReducer, noteStart, sendRevision } from "./note-state.ts";
import type { NoteAction, NoteState, OpenSave } from "./note-state.ts";

interface NoteHooks {
  readonly field: RefObject<HTMLTextAreaElement | null>;
  readonly saved: (itemRevision: number) => void;
}

function useSend(
  itemId: number,
  { draft, found }: Readonly<{ draft: string; found: OpenSave | null }>,
  dispatch: Dispatch<NoteAction>,
  { field, saved }: Readonly<NoteHooks>,
) {
  const database = useLoadedDatabase();

  const follow = useCallback(
    async (sent: Readonly<NoteDraft>, answering: NoteAnswer, resolving: boolean): Promise<void> => {
      const focus = watchFocus();

      try {
        const answer = await answering;
        const choiceStays = answer?.kind === "newer" || answer?.kind === "restoring";

        dispatch({ kind: "answer", answer, sent });

        if (answer?.kind === "saved") saved(answer.itemRevision);
        if (resolving && !choiceStays && focus.unmoved()) field.current?.focus();
      } finally {
        focus.stop();
      }
    },
    [dispatch, field, saved],
  );

  const resume = useEffectEvent(() => {
    if (found === null || found.answer === null) return;

    void follow({ body: found.body, revision: found.revision }, found.answer, false);
  });

  useEffect(() => {
    resume();
  }, []);

  return useCallback(
    async (revision: number, resolving: boolean): Promise<void> => {
      if ((openSave(database, itemId)?.answer ?? null) !== null) return;

      const sent = { body: draft, revision };

      dispatch({ kind: "send" });
      await follow(sent, sendNote(database, itemId, sent), resolving);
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
  };
}

function useKeptDraft(
  itemId: number,
  { saved, draft }: Readonly<NoteState>,
  dirty: boolean,
  { read, held, old }: Recovery,
): boolean {
  const database = useLoadedDatabase();
  const { revision } = saved;
  const removes = useRef(read);
  const replaces = useRef(old);
  const [onlyHere, setOnlyHere] = useState(held);

  useEffect(() => {
    if (!dirty && !removes.current) {
      dropHeldText(database, itemId);
      setOnlyHere(false);
      return;
    }

    const text = dirty ? { body: draft, revision } : null;
    const place = keepDraft(database, itemId, text, replaces.current);

    if (place === "stored") removes.current = true;
    replaces.current = null;
    setOnlyHere(place === "held");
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
  const [{ recovery, found }] = useState(() => ({
    recovery: recoverDraft(database, itemId),
    found: openSave(database, itemId),
  }));
  const [state, dispatch] = useReducer(noteReducer, read, (note) =>
    noteStart(note, recovery.draft, found),
  );
  const { unanswered, attempt } = state;

  useAdoptRead(read, dispatch);

  const forget = useEffectEvent(() => {
    if (attempt !== "saving") forgetUnanswered(database, itemId);
  });

  useEffect(() => {
    if (unanswered === null) forget();
  }, [unanswered]);

  return { recovery, found, state, dispatch };
}

export function useNote(itemId: number, read: Readonly<NoteView>, hooks: Readonly<NoteHooks>) {
  const { field } = hooks;
  const { recovery, found, state, dispatch } = useNoteState(itemId, read);
  const send = useSend(itemId, { draft: state.draft, found }, dispatch, hooks);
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
