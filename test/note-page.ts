import { mock } from "node:test";

import type { NoteView } from "../src/core/contract/note-contract.ts";
import { DatabaseContext } from "../web/src/database-context.ts";
import { useNote } from "../web/src/use-note.ts";
import { ITEM, LIBRARY } from "./note-storage.ts";
import { DATABASE, lastDrawn, openOn } from "./react-page.ts";

const { createElement, useLayoutEffect, useRef } = await import("react");

export const READ = { body: "A", revision: 1 } as const satisfies NoteView;

const ignored = mock.fn();

type Draw = (note: Readonly<ReturnType<typeof useNote>>) => void;

interface Place {
  readonly library: string;
  readonly item: number;
  readonly read: NoteView;
}

const PLACE: Place = { library: LIBRARY, item: ITEM, read: READ };

function Editor({
  item,
  read,
  beforeEffects,
}: Readonly<Pick<Place, "item" | "read"> & { beforeEffects: Draw }>) {
  const field = useRef(null);
  const note = useNote(item, read, { field, saved: ignored });
  const { draft, pending, failed } = note;

  useLayoutEffect(() => {
    beforeEffects(note);
  });

  return createElement(
    "p",
    null,
    `${draft} ${pending ? "saving" : ""}${failed ? "failed" : ""}`,
    createElement("textarea", { ref: field }),
  );
}

const editorAt = ({ library, item, read }: Place, beforeEffects: Draw) =>
  createElement(
    DatabaseContext,
    { value: { ...DATABASE, name: library } },
    createElement(Editor, { item, read, beforeEffects }),
  );

export const openEditor = (
  page: Readonly<Element>,
  beforeEffects: Draw = ignored,
  place: Place = PLACE,
) => openOn(page, editorAt(place, beforeEffects));

export async function openNote(page: Readonly<Element>, place: Place = PLACE) {
  const draws = mock.fn<Draw>();
  const { draw, close } = await openEditor(page, draws, place);

  return {
    note: () => lastDrawn(draws),
    reads: (read: NoteView) => draw(editorAt({ ...place, read }, draws)),
    close,
  };
}
