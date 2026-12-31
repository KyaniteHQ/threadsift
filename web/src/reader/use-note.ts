import { useCallback, useReducer, useState } from "react";
import type { Dispatch, RefObject } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import type { NoteView } from "../../../src/core/contract/note-contract.ts";
import { watchFocus } from "../base/focus-watch.ts";
import { MESSAGES } from "../base/messages.ts";
import { useGuard } from "../base/use-form.ts";
import { useLeaveQuestion } from "../base/use-leave-question.ts";
import { useLoadedDatabase } from "../data/database-context.ts";
import { itemNameOf } from "../data/item-text.ts";
import { putNote } from "../data/keeping-api.ts";
import { useLibraryStore } from "../store/library-store.ts";
import { cleanNote, noteFlags, noteReducer, sendRevision } from "./note-state.ts";
import type { NoteAction, NoteState } from "./note-state.ts";
import { NOTE_LOST } from "./reader-text.ts";

export type NamedItem = Readonly<Pick<Item, "id" | "shownTitle" | "normalizedUrl">>;

interface NoteHooks {
  readonly field: RefObject<HTMLTextAreaElement | null>;
  readonly saved: (itemRevision: number, note: Readonly<NoteView>) => void;
  readonly changed?: (note: Readonly<NoteView>) => void;
  readonly highlight?: number;
}

function useSend(
  item: NamedItem,
  state: Readonly<NoteState>,
  dispatch: Dispatch<NoteAction>,
  { field, saved, changed, highlight }: Readonly<NoteHooks>,
) {
  const database = useLoadedDatabase();
  const { noteWrites } = useLibraryStore();
  const { guard } = useGuard();
  const { draft } = state;
  const revision = sendRevision(state);
  const resolving = state.newer !== null;

  return useCallback((): void => {
    guard(async () => {
      const message = ["note", item.id, highlight].join("-");
      const closings = MESSAGES.titledClosings();
      const focus = watchFocus();

      MESSAGES.close(message);
      dispatch({ kind: "send" });

      try {
        const write = putNote(
          { item: item.id, highlight },
          { body: draft, revision },
          database,
        ).catch(() => null);

        noteWrites.track(item.id, write);

        const answer = await write;
        const choiceStays = answer?.kind === "newer" || answer?.kind === "restoring";

        dispatch({ kind: "answer", answer });
        if (answer?.kind === "newer") changed?.(answer.note);

        if (answer?.kind === "saved") {
          saved(answer.itemRevision, answer.note);
        } else if (field.current === null && MESSAGES.titledClosings() === closings) {
          const text = NOTE_LOST[answer === null ? "unanswered" : "refused"];

          MESSAGES.show(message, { text, title: itemNameOf(item) });
        }

        if (resolving && !choiceStays && focus.unmoved()) field.current?.focus();
      } finally {
        focus.stop();
      }
    });
  }, [
    item,
    draft,
    revision,
    resolving,
    dispatch,
    database,
    noteWrites,
    guard,
    field,
    saved,
    changed,
    highlight,
  ]);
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
    gone: state.attempt === "gone",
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

export function useNote(item: NamedItem, read: Readonly<NoteView>, hooks: Readonly<NoteHooks>) {
  const { field } = hooks;
  const [state, dispatch] = useReducer(noteReducer, read, cleanNote);
  const send = useSend(item, state, dispatch, hooks);
  const shown = view(state);

  useAdoptRead(read, dispatch);
  useLeaveQuestion(shown.dirty || shown.pending);

  const save = useCallback(() => {
    if (shown.canSave) send();
  }, [shown.canSave, send]);

  const keepMine = useCallback(() => {
    if (shown.newer !== null && !shown.tooLong) send();
  }, [shown.newer, shown.tooLong, send]);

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
