import { exceedsNoteLimit, storedNoteBody } from "../../../src/core/contract/note-contract.ts";
import type { NoteView } from "../../../src/core/contract/note-contract.ts";
import type { NoteSaveResult } from "../data/keeping-api.ts";
import type { NoteAnswer } from "../data/save-memory.ts";
import type { NoteDraft } from "./note-draft.ts";

type NoteAttempt = "idle" | "saving" | "failed" | "restoring" | "replaced" | "saved";

export interface OpenSave extends NoteDraft {
  readonly answer: NoteAnswer | null;
}

export interface NoteState {
  readonly saved: NoteView;
  readonly draft: string;
  readonly newer: NoteView | null;
  readonly attempt: NoteAttempt;
  readonly unanswered: NoteDraft | null;
}

export type NoteAction =
  | { readonly kind: "type"; readonly text: string }
  | { readonly kind: "send" }
  | {
      readonly kind: "answer";
      readonly answer: NoteSaveResult | null;
      readonly sent: Readonly<NoteDraft>;
    }
  | { readonly kind: "take-newer" }
  | { readonly kind: "read"; readonly note: NoteView };

function clean(saved: Readonly<NoteView>): NoteState {
  return { saved, draft: saved.body ?? "", newer: null, attempt: "idle", unanswered: null };
}

function settledBy(state: Readonly<NoteState>, note: Readonly<NoteView>): NoteState {
  return storedNoteBody(state.draft) === note.body
    ? clean(note)
    : { ...state, newer: note, attempt: "idle", unanswered: null };
}

function reopened(
  read: Readonly<NoteView>,
  text: string,
  { answer, body, revision }: OpenSave,
): NoteState {
  const held = { ...clean({ body: read.body, revision }), draft: text };

  if (answer !== null) return { ...held, attempt: "saving" };

  return read.revision > revision
    ? settledBy(held, read)
    : { ...held, attempt: "failed", unanswered: { body, revision } };
}

export function noteStart(
  read: Readonly<NoteView>,
  kept: Readonly<NoteDraft> | null,
  open: OpenSave | null,
): NoteState {
  if (open !== null) {
    return reopened(read, open.answer === null ? (kept?.body ?? open.body) : open.body, open);
  }

  return kept === null || storedNoteBody(kept.body) === read.body
    ? clean(read)
    : { ...clean({ body: read.body, revision: kept.revision }), draft: kept.body };
}

export function sendRevision({ saved, unanswered }: Readonly<NoteState>): number {
  return unanswered?.revision ?? saved.revision;
}

export function noteFlags(state: Readonly<NoteState>) {
  const { saved, draft, newer, attempt, unanswered } = state;
  const dirty = unanswered !== null || storedNoteBody(draft) !== (newer ?? saved).body;
  const tooLong = exceedsNoteLimit(draft);
  const pending = attempt === "saving";

  return {
    dirty,
    tooLong,
    pending,
    canSave: dirty && !tooLong && !pending && newer === null && attempt !== "replaced",
  };
}

function refusedAttempt(state: Readonly<NoteState>): "restoring" | "idle" {
  return noteFlags(state).dirty ? "restoring" : "idle";
}

function answered(
  state: Readonly<NoteState>,
  { answer, sent }: Readonly<Extract<NoteAction, { kind: "answer" }>>,
): NoteState {
  if (answer === null) return { ...state, attempt: "failed", newer: null, unanswered: sent };

  switch (answer.kind) {
    case "restoring":
      return { ...state, attempt: refusedAttempt(state) };
    case "library-changed":
      return { ...state, attempt: "replaced", newer: null, unanswered: null };
    case "newer":
      return { ...state, attempt: "idle", newer: answer.note, unanswered: null };
    case "saved":
      return { ...clean(answer.note), attempt: "saved" };
    default:
      return answer satisfies never;
  }
}

function typedAttempt(state: Readonly<NoteState>, text: string) {
  const { attempt } = state;

  switch (attempt) {
    case "saved":
      return "idle";
    case "restoring":
      return refusedAttempt({ ...state, draft: text });
    case "failed":
    case "idle":
    case "saving":
    case "replaced":
      return attempt;
    default:
      return attempt satisfies never;
  }
}

function afterRead(state: Readonly<NoteState>, note: Readonly<NoteView>): NoteState {
  const { attempt } = state;

  if (attempt === "saving" || attempt === "replaced" || note.revision <= sendRevision(state)) {
    return state;
  }

  if (state.unanswered !== null) return settledBy(state, note);

  return state.newer !== null || noteFlags(state).dirty ? state : clean(note);
}

export function noteReducer(state: Readonly<NoteState>, action: Readonly<NoteAction>): NoteState {
  switch (action.kind) {
    case "type":
      return state.attempt === "saving"
        ? state
        : { ...state, draft: action.text, attempt: typedAttempt(state, action.text) };
    case "send":
      return { ...state, attempt: "saving" };
    case "answer":
      return answered(state, action);
    case "take-newer":
      return state.newer === null || state.attempt === "saving" || state.attempt === "replaced"
        ? state
        : clean(state.newer);
    case "read":
      return afterRead(state, action.note);

    default:
      return action satisfies never;
  }
}
