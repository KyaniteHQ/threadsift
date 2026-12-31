import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";

import type { Highlight, HighlightsView } from "../../../src/core/contract/highlight-contract.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import type { NoteView } from "../../../src/core/contract/note-contract.ts";
import { MESSAGES } from "../base/messages.ts";
import { serialQueue } from "../base/serial-queue.ts";
import { useLoadedDatabase, useVisitor } from "../data/database-context.ts";
import { dropHighlight, keepHighlight } from "../data/keeping-api.ts";
import { HighlightBox } from "./HighlightBox.tsx";
import { HighlightsContext, useSpanIndex } from "./highlights-context.ts";
import type { HighlightsApi } from "./highlights-context.ts";
import {
  HIGHLIGHT_BOX,
  HIGHLIGHT_NOTE_SAVED,
  KEEP_FAILURES,
  KEPT_ANNOUNCEMENT,
  REMOVED_ANNOUNCEMENT,
  REMOVE_FAILED,
} from "./reader-text.ts";
import { useHighlightBox } from "./use-highlight-box.ts";
import type { Box, BoxState, OpenBox } from "./use-highlight-box.ts";
import type { DetailActions } from "./use-item-detail.ts";
import { useReveal } from "./use-reveal.ts";
import type { KeepDraft } from "./use-selection-draft.ts";

const MESSAGE = "highlight";

function added(view: HighlightsView, highlight: Readonly<Highlight>): HighlightsView {
  return view.items.some(({ id }) => id === highlight.id)
    ? view
    : { ...view, items: [...view.items, highlight] };
}

function without(view: HighlightsView, id: number): HighlightsView {
  return { ...view, items: view.items.filter((item) => item.id !== id) };
}

function withNote(view: HighlightsView, id: number, note: Readonly<NoteView>): HighlightsView {
  return { ...view, items: view.items.map((item) => (item.id === id ? { ...item, note } : item)) };
}

type Removal = "removed" | "changed" | "failed";

interface Providing {
  readonly item: Item;
  readonly view: HighlightsView;
  readonly actions: DetailActions;
  readonly announce: (text: string) => void;
}

function useHighlightWrites(
  { item, actions, announce }: Readonly<Omit<Providing, "view">>,
  { hold, settle, stopRemoval, close }: Readonly<BoxState>,
) {
  const [serial] = useState(serialQueue);
  const database = useLoadedDatabase();
  const { reload, editHighlights } = actions;

  return useMemo(() => {
    const fail = (text: string): void => {
      MESSAGES.show(MESSAGE, { text });
    };

    const start = (): void => {
      MESSAGES.close(MESSAGE);
      announce("");
    };

    return {
      keep: async (draft: Readonly<KeepDraft>, thenNote: boolean): Promise<void> => {
        const { target, revision, selector, range } = draft;

        start();
        hold({ kind: "marked", draft, keeping: true });

        const answer = await serial(() =>
          keepHighlight(item.id, { target, revision, selector }, database).catch(() => null),
        );

        if (answer?.kind !== "kept") {
          const why = answer?.kind ?? "failed";

          if (why === "failed" || why === "changed") reload();
          settle(draft, { kind: "marked", draft, keeping: false });
          fail(KEEP_FAILURES[why]);

          return;
        }

        const { highlight, itemRevision } = answer;

        editHighlights((view) => added(view, highlight), itemRevision);

        const next: Box | null = thenNote
          ? {
              kind: "saved",
              ids: [highlight.id],
              place: range,
              editing: highlight,
              noteChanged: null,
            }
          : null;
        const settled = settle(draft, next);

        if (settled) document.getSelection()?.removeAllRanges();
        if (!settled || next === null) announce(KEPT_ANNOUNCEMENT);
      },

      remove: async (highlight: Readonly<Highlight>, box: Box): Promise<Removal> => {
        start();

        const answer = await serial(() =>
          dropHighlight(item.id, highlight, database).catch(() => null),
        );

        if (answer === null) {
          reload();
          fail(REMOVE_FAILED);

          return "failed";
        }

        if (answer.kind === "changed") {
          const { id, note } = answer.highlight;

          let told = false;

          flushSync(() => {
            editHighlights((view) => withNote(view, id, note), null);
            told = stopRemoval(box, id);
          });
          if (!told) fail(HIGHLIGHT_BOX.changed);

          return "changed";
        }

        flushSync(() => {
          editHighlights((view) => without(view, highlight.id), answer.itemRevision);
        });
        announce(REMOVED_ANNOUNCEMENT);

        return "removed";
      },

      newer: (id: number, note: Readonly<NoteView>): void => {
        editHighlights((view) => withNote(view, id, note), null);
      },

      noted: (id: number, note: Readonly<NoteView>, itemRevision: number): void => {
        editHighlights((view) => withNote(view, id, note), itemRevision);
        close();
        announce(HIGHLIGHT_NOTE_SAVED);
      },
    };
  }, [
    item.id,
    database,
    serial,
    reload,
    editHighlights,
    announce,
    hold,
    settle,
    stopRemoval,
    close,
  ]);
}

export type HighlightWrites = ReturnType<typeof useHighlightWrites>;

type HighlightsProps = Providing & Readonly<{ children: ReactNode }>;

function Highlights({
  view: { items },
  open,
  children,
}: Readonly<{
  view: HighlightsView;
  open: OpenBox | null;
  children: ReactNode;
}>) {
  const { reveal, show, showComment } = useReveal(items, open);
  const spans = useSpanIndex(items);

  const api = useMemo<HighlightsApi>(
    () => ({ items, spans, reveal, show, showComment }),
    [items, spans, reveal, show, showComment],
  );

  return <HighlightsContext value={api}>{children}</HighlightsContext>;
}

function OwnHighlights({ children, ...props }: HighlightsProps) {
  const { item, view } = props;
  const state = useHighlightBox(view.revisions);
  const writes = useHighlightWrites(props, state);
  const { box } = state;

  return (
    <Highlights view={view} open={state.open}>
      {children}
      {box === null ? null : (
        <HighlightBox box={box} state={state} item={item} items={view.items} writes={writes} />
      )}
    </Highlights>
  );
}

export function HighlightsProvider(props: HighlightsProps) {
  return useVisitor() ? (
    <Highlights view={props.view} open={null}>
      {props.children}
    </Highlights>
  ) : (
    <OwnHighlights {...props} />
  );
}
