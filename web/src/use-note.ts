import { useCallback, useEffect, useReducer, useRef } from "react";
import type { Dispatch, RefObject } from "react";

import type { NoteView } from "../../src/core/contract/note-contract.ts";
import { useDatabase } from "./database-context.ts";
import { putNote } from "./keeping-api.ts";
import { draftOf, keepDraft } from "./note-draft.ts";
import { noteFlags, noteReducer, noteStart } from "./note-state.ts";
import type { NoteAction, NoteState } from "./note-state.ts";

function useSend(
  itemId: number,
  draft: string,
  dispatch: Dispatch<NoteAction>,
  field: RefObject<HTMLTextAreaElement | null>,
) {
  const sending = useRef(false);

  return useCallback(
    async (revision: number, resolving: boolean): Promise<void> => {
      if (sending.current) return;

      sending.current = true;
      dispatch({ kind: "send" });

      const answer = await putNote(itemId, { body: draft, revision }).catch(() => null);

      sending.current = false;
      dispatch({ kind: "answer", answer, body: draft });

      if (resolving && answer?.kind === "saved") field.current?.focus();
    },
    [itemId, draft, dispatch, field],
  );
}

function view(state: Readonly<NoteState>) {
  const { dirty, tooLong, pending, canSave } = noteFlags(state);

  return {
    draft: state.draft,
    newer: state.newer,
    pending,
    failed: state.attempt === "failed",
    held: state.attempt === "restoring",
    justSaved: state.attempt === "saved" && !dirty,
    tooLong,
    canSave,
    dirty,
    bare: state.draft === "" && (state.saved.body ?? "") === "",
  };
}

function useKeptDraft(itemId: number, { saved, draft }: Readonly<NoteState>, dirty: boolean) {
  const database = useDatabase();
  const { revision } = saved;

  useEffect(() => {
    keepDraft(database, itemId, dirty ? { body: draft, revision } : null);
  }, [database, itemId, dirty, draft, revision]);
}

export function useNote(
  itemId: number,
  initial: Readonly<NoteView>,
  field: RefObject<HTMLTextAreaElement | null>,
) {
  const database = useDatabase();
  const [state, dispatch] = useReducer(noteReducer, initial, (saved) =>
    noteStart(saved, draftOf(database, itemId)),
  );

  const send = useSend(itemId, state.draft, dispatch, field);
  const shown = view(state);
  const { saved, newer } = state;
  useKeptDraft(itemId, state, shown.dirty || shown.pending);

  const save = useCallback(() => {
    if (shown.canSave) void send(saved.revision, false);
  }, [shown.canSave, send, saved.revision]);

  const keepMine = useCallback(() => {
    if (newer !== null && !shown.tooLong) void send(newer.revision, true);
  }, [newer, shown.tooLong, send]);

  const takeNewer = useCallback(() => {
    if (shown.pending) return;

    dispatch({ kind: "take-newer" });
    field.current?.focus();
  }, [shown.pending, field]);

  const edit = useCallback((text: string) => {
    dispatch({ kind: "type", text });
  }, []);

  return { ...shown, edit, save, keepMine, takeNewer };
}
