import { useCallback, useReducer, useState } from "react";
import type { Dispatch, RefObject } from "react";

import type { NoteView } from "../../../src/core/contract/note-contract.ts";
import { watchFocus } from "../base/focus-watch.ts";
import { useGuard } from "../base/use-form.ts";
import { useLoadedDatabase } from "../data/database-context.ts";
import { putNote } from "../data/keeping-api.ts";
import { useLibraryStore } from "../store/library-store.ts";
import { cleanNote, noteFlags, noteReducer, sendRevision } from "./note-state.ts";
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
  const { noteWrites } = useLibraryStore();
  const { guard } = useGuard();

  return useCallback(
    (revision: number, resolving: boolean): void => {
      guard(async () => {
        const focus = watchFocus();
        const write = noteWrites.leave(itemId);

        dispatch({ kind: "send" });

        try {
          const answer = await putNote(itemId, { body: draft, revision }, database).catch(
            () => null,
          );
          const choiceStays = answer?.kind === "newer" || answer?.kind === "restoring";

          noteWrites.settle(write, answer === null ? "lost" : "answered");
          dispatch({ kind: "answer", answer, revision });

          if (answer?.kind === "saved") saved(answer.itemRevision);
          if (resolving && !choiceStays && focus.unmoved()) field.current?.focus();
        } finally {
          focus.stop();
        }
      });
    },
    [itemId, draft, dispatch, database, noteWrites, guard, field, saved],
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

function useAdoptRead(read: Readonly<NoteView>, dispatch: Dispatch<NoteAction>): void {
  const [seen, setSeen] = useState(read);

  if (seen !== read) {
    setSeen(read);
    dispatch({ kind: "read", note: read });
  }
}

export function useNote(itemId: number, read: Readonly<NoteView>, hooks: Readonly<NoteHooks>) {
  const { field } = hooks;
  const [state, dispatch] = useReducer(noteReducer, read, cleanNote);
  const send = useSend(itemId, state.draft, dispatch, hooks);
  const shown = view(state);
  const { newer } = state;
  const revision = sendRevision(state);

  useAdoptRead(read, dispatch);

  const save = useCallback(() => {
    if (shown.canSave) send(revision, false);
  }, [shown.canSave, send, revision]);

  const keepMine = useCallback(() => {
    if (newer !== null && !shown.tooLong) send(newer.revision, true);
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

  return { ...shown, edit, save, keepMine, takeNewer };
}
