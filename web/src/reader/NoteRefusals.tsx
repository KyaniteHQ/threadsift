import type { NoteView } from "../../../src/core/contract/note-contract.ts";
import { AssertiveNote } from "../kit/Alert.tsx";
import { MAIN_BUTTON_CLASS, PLAIN_BUTTON_CLASS } from "../kit/button-class.ts";
import { Button } from "../kit/Button.tsx";
import { NOTE_TEXT_CLASS } from "../kit/text-class.ts";
import { PROBLEM_CLASS } from "./reader-class.ts";
import {
  NOTE_CHANGED,
  NOTE_KEEP_MINE,
  NOTE_NEWER_EMPTY,
  NOTE_NEWER_LABEL,
  NOTE_REFUSALS,
  NOTE_TOO_LONG,
  NOTE_USE_NEWER,
} from "./reader-text.ts";
import type { useNote } from "./use-note.ts";

function Newer({
  note,
  pending,
  tooLong,
  keepMine,
  takeNewer,
}: Readonly<{
  note: NoteView;
  pending: boolean;
  tooLong: boolean;
  keepMine: () => void;
  takeNewer: () => void;
}>) {
  return (
    <div className="mt-2 grid gap-3">
      <p className="text-meta text-warn">{NOTE_CHANGED}</p>
      <blockquote
        className={`border-s-2 border-line ps-3 ${NOTE_TEXT_CLASS}`}
        dir="auto"
        aria-label={NOTE_NEWER_LABEL}
      >
        {note.body ?? <span className="text-muted">{NOTE_NEWER_EMPTY}</span>}
      </blockquote>
      <div className="flex flex-wrap gap-3">
        <Button className={MAIN_BUTTON_CLASS} blocked={pending || tooLong} onClick={keepMine}>
          {NOTE_KEEP_MINE}
        </Button>
        <Button className={PLAIN_BUTTON_CLASS} blocked={pending} onClick={takeNewer}>
          {NOTE_USE_NEWER}
        </Button>
      </div>
    </div>
  );
}

export function NoteRefusals({
  note: { refusal, tooLong, newer, pending, keepMine, takeNewer },
}: Readonly<{ note: ReturnType<typeof useNote> }>) {
  return (
    <>
      <AssertiveNote className={PROBLEM_CLASS}>
        {refusal === null ? null : NOTE_REFUSALS[refusal]}
      </AssertiveNote>
      <AssertiveNote className={PROBLEM_CLASS}>{tooLong ? NOTE_TOO_LONG : null}</AssertiveNote>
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
