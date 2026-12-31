import { useCallback, useEffect, useId, useRef } from "react";
import type { RefObject } from "react";

import type { Highlight } from "../../../src/core/contract/highlight-contract.ts";
import type { NoteResponse } from "../../../src/core/contract/note-contract.ts";
import { SETTINGS } from "../base/access-text.ts";
import { useFocusOnMount } from "../base/use-form.ts";
import { ACTIONS_CLASS, MAIN_BUTTON_CLASS, TEXT_BUTTON_CLASS } from "../kit/button-class.ts";
import { Button } from "../kit/Button.tsx";
import { NoteField } from "./NoteField.tsx";
import { NoteRefusals } from "./NoteRefusals.tsx";
import { HIGHLIGHT_BOX } from "./reader-text.ts";
import { useNote } from "./use-note.ts";
import type { NamedItem } from "./use-note.ts";

export function HighlightNote({
  item,
  highlight: { id, note: read },
  unsavedRef,
  noted,
  newer,
  cancel,
}: Readonly<{
  item: NamedItem;
  highlight: Highlight;
  unsavedRef: RefObject<HTMLElement | null>;
  noted: (id: number, note: NoteResponse["note"], itemRevision: number) => void;
  newer: (id: number, note: NoteResponse["note"]) => void;
  cancel: () => void;
}>) {
  const field = useRef<HTMLTextAreaElement>(null);
  const choices = useRef<HTMLDivElement>(null);
  const label = useId();

  const saved = useCallback(
    ({ note, itemRevision }: NoteResponse) => {
      noted(id, note, itemRevision);
    },
    [id, noted],
  );

  const changed = useCallback(
    (found: NoteResponse["note"]) => {
      newer(id, found);
    },
    [id, newer],
  );

  const note = useNote(item, read, { field, saved, changed, highlight: id });
  const { dirty, pending } = note;
  const refused = note.newer !== null;

  useFocusOnMount(field);

  useEffect(() => {
    unsavedRef.current = dirty || pending ? field.current : null;

    return () => {
      unsavedRef.current = null;
    };
  }, [dirty, pending, unsavedRef]);

  useEffect(() => {
    if (refused) choices.current?.scrollIntoView({ block: "nearest" });
  }, [refused]);

  return (
    <div className="grid grid-cols-1 gap-1">
      <label htmlFor={label} className="font-ctl">
        {HIGHLIGHT_BOX.noteLabel}
      </label>
      <NoteField note={note} fieldRef={field} id={label} />
      <div ref={choices} className="grid gap-1">
        <NoteRefusals note={note} />
      </div>
      <div className={`mt-2 ${ACTIONS_CLASS}`}>
        <Button className={MAIN_BUTTON_CLASS} blocked={!note.canSave} onClick={note.save}>
          {HIGHLIGHT_BOX.saveNote}
        </Button>
        <Button className={TEXT_BUTTON_CLASS} blocked={pending} onClick={cancel}>
          {SETTINGS.cancel}
        </Button>
      </div>
    </div>
  );
}
