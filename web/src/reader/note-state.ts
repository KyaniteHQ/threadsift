import { exceedsNoteLimit, storedNoteBody } from "../../../src/core/contract/note-contract.ts";
import type { NoteView } from "../../../src/core/contract/note-contract.ts";
import type { NoteSaveResult } from "../data/keeping-api.ts";

type Refusal = "failed" | "restoring" | "replaced" | "gone";

type NoteAttempt = "idle" | "saving" | "saved" | Refusal;

export interface NoteState {
  readonly saved: NoteView;
  readonly draft: string;
  readonly newer: NoteView | null;
  readonly attempt: NoteAttempt;
  readonly unansweredRevision: number | null;
}

export type NoteAction =
  | { readonly kind: "type"; readonly text: string }
  | { readonly kind: "send" }
  | { readonly kind: "answer"; readonly answer: NoteSaveResult | null }
  | { readonly kind: "take-newer" }
  | { readonly kind: "read"; readonly note: NoteView };

export function cleanNote(saved: Readonly<NoteView>): NoteState {
  return { saved, draft: saved.body ?? "", newer: null, attempt: "idle", unansweredRevision: null };
}

function settledBy(state: Readonly<NoteState>, note: Readonly<NoteView>): NoteState {
  return storedNoteBody(state.draft) === note.body
    ? cleanNote(note)
    : { ...state, newer: note, attempt: "idle", unansweredRevision: null };
}

export function isOver({ attempt }: Readonly<NoteState>): boolean {
  return attempt === "replaced" || attempt === "gone";
}

export function refusalOf({ attempt }: Readonly<NoteState>): Refusal | null {
  return attempt === "idle" || attempt === "saving" || attempt === "saved" ? null : attempt;
}

export function sendRevision({ saved, newer, unansweredRevision }: Readonly<NoteState>): number {
  return newer?.revision ?? unansweredRevision ?? saved.revision;
}

export function noteFlags(state: Readonly<NoteState>) {
  const { saved, draft, newer, attempt, unansweredRevision } = state;
  const dirty = unansweredRevision !== null || storedNoteBody(draft) !== (newer ?? saved).body;
  const tooLong = exceedsNoteLimit(draft);
  const pending = attempt === "saving";

  return {
    dirty,
    tooLong,
    pending,
    canSave: dirty && !tooLong && !pending && newer === null && !isOver(state),
  };
}

function refusedAttempt(state: Readonly<NoteState>): "restoring" | "idle" {
  return noteFlags(state).dirty ? "restoring" : "idle";
}

function answered(
  state: Readonly<NoteState>,
  { answer }: Readonly<Extract<NoteAction, { kind: "answer" }>>,
): NoteState {
  if (answer === null) {
    return { ...state, attempt: "failed", newer: null, unansweredRevision: sendRevision(state) };
  }

  switch (answer.kind) {
    case "restoring":
      return { ...state, attempt: refusedAttempt(state) };
    case "library-changed":
      return { ...state, attempt: "replaced", newer: null, unansweredRevision: null };
    case "gone":
      return { ...state, attempt: "gone", newer: null, unansweredRevision: null };
    case "newer":
      return { ...state, attempt: "idle", newer: answer.note, unansweredRevision: null };
    case "saved":
      return { ...cleanNote(answer.note), attempt: "saved" };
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
    case "gone":
      return attempt;
    default:
      return attempt satisfies never;
  }
}

function afterRead(state: Readonly<NoteState>, note: Readonly<NoteView>): NoteState {
  const { attempt } = state;

  if (attempt === "saving" || isOver(state) || note.revision <= sendRevision(state)) {
    return state;
  }

  if (state.unansweredRevision !== null) return settledBy(state, note);

  return state.newer !== null || noteFlags(state).dirty ? state : cleanNote(note);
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
      return state.newer === null || state.attempt === "saving" || isOver(state)
        ? state
        : cleanNote(state.newer);
    case "read":
      return afterRead(state, action.note);

    default:
      return action satisfies never;
  }
}
