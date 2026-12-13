import { exceedsNoteLimit, storedNoteBody } from "../../src/core/contract/note-contract.ts";
import type { NoteView } from "../../src/core/contract/note-contract.ts";
import type { NoteSaveResult } from "./keeping-api.ts";
import type { NoteDraft } from "./note-draft.ts";

type NoteAttempt = "idle" | "saving" | "failed" | "restoring" | "replaced" | "saved";

export interface NoteState {
  readonly saved: NoteView;
  readonly draft: string;
  readonly newer: NoteView | null;
  readonly attempt: NoteAttempt;
}

export type NoteAction =
  | { readonly kind: "type"; readonly text: string }
  | { readonly kind: "send" }
  | { readonly kind: "answer"; readonly answer: NoteSaveResult | null; readonly body: string }
  | { readonly kind: "take-newer" }
  | { readonly kind: "read"; readonly note: NoteView };

export function noteStart(saved: Readonly<NoteView>, kept: Readonly<NoteDraft> | null): NoteState {
  const keptDraft = kept === null || storedNoteBody(kept.body) === saved.body ? null : kept;

  return {
    saved: { body: saved.body, revision: keptDraft?.revision ?? saved.revision },
    draft: keptDraft?.body ?? saved.body ?? "",
    newer: null,
    attempt: "idle",
  };
}

export function noteFlags({ saved, draft, newer, attempt }: Readonly<NoteState>) {
  const dirty = storedNoteBody(draft) !== saved.body;
  const tooLong = exceedsNoteLimit(draft);
  const pending = attempt === "saving";

  return {
    dirty,
    tooLong,
    pending,
    canSave: dirty && !tooLong && !pending && newer === null && attempt !== "replaced",
  };
}

function answered(
  state: Readonly<NoteState>,
  { answer, body }: Readonly<Extract<NoteAction, { kind: "answer" }>>,
): NoteState {
  if (answer === null) return { ...state, attempt: "failed" };

  switch (answer.kind) {
    case "restoring":
      return { ...state, attempt: "restoring" };
    case "library-changed":
      return { ...state, attempt: "replaced", newer: null };
    case "newer":
      return { ...state, attempt: "idle", newer: answer.note };
    case "saved":
      return {
        ...state,
        attempt: "saved",
        saved: answer.note,
        newer: null,
        draft: state.draft === body ? (answer.note.body ?? "") : state.draft,
      };
    default: {
      const exhaustive: never = answer;

      return exhaustive;
    }
  }
}

function typedAttempt({ saved, attempt }: Readonly<NoteState>, text: string): NoteAttempt {
  switch (attempt) {
    case "saved":
      return "idle";
    case "failed":
    case "restoring":
      return storedNoteBody(text) === saved.body ? "idle" : attempt;
    case "idle":
    case "saving":
    case "replaced":
      return attempt;
    default: {
      const exhaustive: never = attempt;

      return exhaustive;
    }
  }
}

function adopts(state: Readonly<NoteState>, note: Readonly<NoteView>): boolean {
  return (
    note.revision > state.saved.revision &&
    state.attempt !== "saving" &&
    state.newer === null &&
    !noteFlags(state).dirty
  );
}

export function noteReducer(state: Readonly<NoteState>, action: Readonly<NoteAction>): NoteState {
  switch (action.kind) {
    case "type":
      return { ...state, draft: action.text, attempt: typedAttempt(state, action.text) };
    case "send":
      return {
        ...state,
        attempt: "saving",
      };
    case "answer":
      return answered(state, action);
    case "take-newer":
      return state.newer === null || state.attempt === "saving" || state.attempt === "replaced"
        ? state
        : {
            ...state,
            saved: state.newer,
            draft: state.newer.body ?? "",
            newer: null,
            attempt: "idle",
          };
    case "read":
      return adopts(state, action.note)
        ? { ...state, saved: action.note, draft: action.note.body ?? "", attempt: "idle" }
        : state;

    default: {
      const exhaustive: never = action;

      return exhaustive;
    }
  }
}
