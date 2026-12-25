import { useCallback, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";

import type { Highlight, HighlightsView } from "../../../src/core/contract/highlight-contract.ts";
import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { useVisitor, useLoadedDatabase } from "../data/database-context.ts";
import { dropHighlight, keepHighlight } from "../data/keeping-api.ts";
import { HighlightsContext, PanelContext, useSpanIndex } from "./highlights-context.ts";
import type { HighlightsApi, Failure } from "./highlights-context.ts";
import {
  KEEP_FAILED,
  KEEP_REFUSED,
  KEEP_RESTORING,
  KEEP_STALE,
  KEPT_ANNOUNCEMENT,
  REMOVED_ANNOUNCEMENT,
  REMOVE_FAILED,
  SELECT_FAILED,
} from "./reader-text.ts";
import { useHighlightPanel } from "./use-highlight-panel.ts";
import type { DetailActions } from "./use-item-detail.ts";
import { useReveal } from "./use-reveal.ts";
import type { KeepDraft } from "./use-selection-draft.ts";

interface Outcome {
  readonly announce: (text: string) => void;
  readonly fail: (text: string | null) => void;
  readonly dismiss: () => void;
  readonly reopen: (draft: Readonly<KeepDraft>) => void;
}

function added(view: HighlightsView, highlight: Readonly<Highlight>): HighlightsView {
  return view.items.some(({ id }) => id === highlight.id)
    ? view
    : { ...view, items: [...view.items, highlight] };
}

function without(view: HighlightsView, id: number): HighlightsView {
  return { ...view, items: view.items.filter((item) => item.id !== id) };
}

function useSerial() {
  const tail = useRef<Promise<unknown>>(Promise.resolve());

  return useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const run = tail.current.then(task);
    tail.current = run.catch(NOTHING);

    return run;
  }, []);
}

type Serial = ReturnType<typeof useSerial>;

type WrittenItem = Readonly<{ id: number; database: string }>;

function startKeep({ dismiss, announce }: Readonly<Pick<Outcome, "dismiss" | "announce">>) {
  dismiss();
  document.getSelection()?.removeAllRanges();
  announce("");
}

function useKeep(item: WrittenItem, serial: Serial, actions: DetailActions, outcome: Outcome) {
  const { reload, editHighlights } = actions;
  const { announce, fail, dismiss, reopen } = outcome;

  return useCallback(
    async (draft: Readonly<KeepDraft>): Promise<void> => {
      const { target, revision, selector } = draft;
      startKeep({ dismiss, announce });

      const answer = await serial(() =>
        keepHighlight(item.id, { target, revision, selector }, item.database).catch(() => null),
      );

      if (answer === null) {
        reload();
        fail(KEEP_FAILED);

        return;
      }

      switch (answer.kind) {
        case "refused":
          fail(KEEP_REFUSED);

          return;
        case "restoring":
          reopen(draft);
          fail(KEEP_RESTORING);

          return;
        case "changed":
          reload();
          fail(KEEP_STALE);

          return;
        case "kept":
          editHighlights((view) => added(view, answer.highlight), answer.itemRevision);
          fail(null);
          announce(KEPT_ANNOUNCEMENT);

          return;
        default: {
          const exhaustive: never = answer;

          return exhaustive;
        }
      }
    },
    [item, serial, reload, editHighlights, announce, fail, dismiss, reopen],
  );
}

function useRemove(item: WrittenItem, serial: Serial, actions: DetailActions, outcome: Outcome) {
  const { reload, editHighlights } = actions;
  const { announce, fail, dismiss } = outcome;

  return useCallback(
    async (id: number): Promise<boolean> => {
      dismiss();
      announce("");

      const removed = await serial(() =>
        dropHighlight(item.id, id, item.database).then(
          (itemRevision) => ({ itemRevision }),
          () => null,
        ),
      );

      if (removed === null) {
        reload();
        fail(REMOVE_FAILED);

        return false;
      }

      flushSync(() => {
        editHighlights((view) => without(view, id), removed.itemRevision);
      });
      fail(null);
      announce(REMOVED_ANNOUNCEMENT);

      return true;
    },
    [item, serial, reload, editHighlights, announce, fail, dismiss],
  );
}

function useHighlightWrites(itemId: number, actions: DetailActions, outcome: Outcome) {
  const serial = useSerial();
  const database = useLoadedDatabase();
  const item = useMemo(() => ({ id: itemId, database }), [itemId, database]);

  return {
    keep: useKeep(item, serial, actions, outcome),
    remove: useRemove(item, serial, actions, outcome),
  };
}

function HighlightContent({
  itemId,
  view,
  actions,
  announce,
  children,
  editing,
  noteShown,
}: Readonly<{
  noteShown: boolean;
  editing: Readonly<ReturnType<typeof useHighlightPanel>>;
  itemId: number;
  view: HighlightsView;
  actions: DetailActions;
  announce: (text: string) => void;
  children: ReactNode;
}>) {
  const { panel, dismiss, reopen, unavailable } = editing;
  const [failed, fail] = useState<string | null>(null);
  const { reveal, show } = useReveal(view.items, noteShown);
  const spans = useSpanIndex(view.items);
  const outcome = { announce, fail, dismiss, reopen };
  const { keep, remove } = useHighlightWrites(itemId, actions, outcome);

  const failure = useMemo<Failure | null>(() => {
    if (failed !== null) return { text: failed, reloads: unavailable };

    return unavailable ? { text: SELECT_FAILED, reloads: true } : null;
  }, [failed, unavailable]);

  const api = useMemo<HighlightsApi>(
    () => ({
      items: view.items,
      spans,
      failure,
      reveal,
      keep: (draft) => void keep(draft),
      remove,
      dismiss,
      show,
    }),
    [view.items, spans, failure, reveal, keep, remove, dismiss, show],
  );

  return (
    <HighlightsContext value={api}>
      <PanelContext value={panel}>{children}</PanelContext>
    </HighlightsContext>
  );
}

type HighlightProps = Omit<Parameters<typeof HighlightContent>[0], "editing" | "noteShown">;

const READ_ONLY = { panel: null, dismiss: NOTHING, reopen: NOTHING, unavailable: false };

function EditableHighlights(props: Readonly<HighlightProps>) {
  const editing = useHighlightPanel(props.view.revisions);
  return <HighlightContent {...props} noteShown editing={editing} />;
}

export function HighlightsProvider({
  note,
  ...props
}: Readonly<HighlightProps & { note: string | null }>) {
  const visitor = useVisitor();
  return visitor ? (
    <HighlightContent {...props} noteShown={note !== null} editing={READ_ONLY} />
  ) : (
    <EditableHighlights {...props} />
  );
}
