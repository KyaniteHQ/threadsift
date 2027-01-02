import { useCallback, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";

import type { ExactQuote } from "../../../src/core/contract/exact-quotes.ts";
import type { Highlight, HighlightsView } from "../../../src/core/contract/highlight-contract.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import type { NoteView } from "../../../src/core/contract/note-contract.ts";
import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { languageOf } from "../base/language.ts";
import { serialQueue } from "../base/serial-queue.ts";
import type { Serial } from "../base/serial-queue.ts";
import { useVisitor, useLoadedDatabase } from "../data/database-context.ts";
import { dropHighlight, keepHighlight } from "../data/keeping-api.ts";
import { HighlightNote } from "./HighlightNote.tsx";
import { HighlightsContext, PanelContext, useSpanIndex } from "./highlights-context.ts";
import type { Failure, HighlightsApi, NotePanel, Removal } from "./highlights-context.ts";
import {
  HIGHLIGHT_NOTE,
  KEEP_FAILED,
  KEEP_REFUSED,
  KEEP_RESTORING,
  KEEP_STALE,
  KEEP_TOO_LONG,
  KEPT_ANNOUNCEMENT,
  REMOVED_ANNOUNCEMENT,
  REMOVE_FAILED,
  SELECT_FAILED,
} from "./reader-text.ts";
import { useHighlightPanel } from "./use-highlight-panel.ts";
import type { DetailActions } from "./use-item-detail.ts";
import type { NamedItem } from "./use-note.ts";
import { useReveal } from "./use-reveal.ts";
import type { KeepDraft } from "./use-selection-draft.ts";

type Editing = Readonly<ReturnType<typeof useHighlightPanel>>;

interface Outcome extends Editing {
  readonly announce: (text: string) => void;
  readonly fail: (text: string | null) => void;
}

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

type WrittenItem = Readonly<{ id: number; database: string }>;

function clearSelection(): void {
  document.getSelection()?.removeAllRanges();
}

function useKeep(item: WrittenItem, serial: Serial, actions: DetailActions, outcome: Outcome) {
  const { reload, editHighlights } = actions;
  const { announce, fail, shown, open, dismiss, reopen } = outcome;

  return useCallback(
    async (draft: Readonly<KeepDraft>, thenNote: boolean): Promise<void> => {
      const { target, revision, selector, range } = draft;
      const stillShown = () => shown.current?.kind === "keep" && shown.current.draft === draft;

      announce("");

      if (!thenNote) {
        dismiss();
        clearSelection();
      }

      const answer = await serial(() =>
        keepHighlight(item.id, { target, revision, selector }, item.database).catch(() => null),
      );

      if (answer?.kind === "restoring") {
        reopen(draft);
        fail(KEEP_RESTORING);

        return;
      }

      const waited = stillShown();

      if (waited) {
        dismiss();
        clearSelection();
      }

      if (answer === null) {
        reload();
        fail(KEEP_FAILED);

        return;
      }

      switch (answer.kind) {
        case "refused":
          fail(KEEP_REFUSED);

          return;
        case "too-long":
          fail(KEEP_TOO_LONG);

          return;
        case "changed":
          reload();
          fail(KEEP_STALE);

          return;
        case "kept":
          editHighlights((view) => added(view, answer.highlight), answer.itemRevision);
          fail(null);

          announce(KEPT_ANNOUNCEMENT);
          if (waited) open({ kind: "note", highlight: answer.highlight, at: range });

          return;
        default:
          return answer satisfies never;
      }
    },
    [item, serial, reload, editHighlights, announce, fail, shown, open, dismiss, reopen],
  );
}

function useRemove(item: WrittenItem, serial: Serial, actions: DetailActions, outcome: Outcome) {
  const { reload, editHighlights } = actions;
  const { announce, fail, shown, unsaved, open, dismiss } = outcome;

  return useCallback<HighlightsApi["remove"]>(
    async (highlight, panel): Promise<Removal> => {
      if (unsaved.current !== null) {
        unsaved.current.focus();

        return "failed";
      }

      dismiss();
      announce("");

      const answer = await serial(() =>
        dropHighlight(item.id, highlight, item.database).catch(() => null),
      );

      if (answer === null) {
        reload();
        fail(REMOVE_FAILED);

        return "failed";
      }

      fail(null);
      flushSync(() => {
        if (answer.kind === "changed") {
          const { id, note } = answer.highlight;

          editHighlights((view) => withNote(view, id, note), null);
        } else {
          editHighlights((view) => without(view, highlight.id), answer.itemRevision);
        }
      });

      if (answer.kind === "removed") {
        announce(REMOVED_ANNOUNCEMENT);
      } else if (panel.anchor.isConnected && shown.current === null) {
        open({ ...panel, noteChanged: highlight.id });
      } else {
        fail(HIGHLIGHT_NOTE.changed);
      }

      return answer.kind;
    },
    [item, serial, reload, editHighlights, announce, fail, shown, unsaved, open, dismiss],
  );
}

function useHighlightWrites(itemId: number, actions: DetailActions, outcome: Outcome) {
  const [serial] = useState(serialQueue);
  const database = useLoadedDatabase();
  const item = useMemo(() => ({ id: itemId, database }), [itemId, database]);

  return {
    keep: useKeep(item, serial, actions, outcome),
    remove: useRemove(item, serial, actions, outcome),
  };
}

interface ContentProps {
  readonly item: NamedItem & Readonly<Pick<Item, "postLanguage">>;
  readonly view: HighlightsView;
  readonly exactQuote: ExactQuote;
  readonly actions: DetailActions;
  readonly announce: (text: string) => void;
  readonly children: ReactNode;
  readonly editing: Editing;
  readonly noteShown: boolean;
}

function OwnNote({
  item,
  view,
  actions: { editHighlights },
  announce,
  editing: { unsaved, closeNote },
  panel,
}: Readonly<Omit<ContentProps, "children" | "noteShown"> & { panel: NotePanel }>) {
  const { id } = panel.highlight;

  const stored = useCallback(
    (note: Readonly<NoteView>, itemRevision: number | null = null): void => {
      editHighlights((was) => withNote(was, id, note), itemRevision);
    },
    [id, editHighlights],
  );

  return (
    <HighlightNote
      key={id}
      item={item}
      highlight={view.items.find((each) => each.id === id) ?? panel.highlight}
      at={panel.at}
      unsavedRef={unsaved}
      stored={stored}
      announce={announce}
      close={closeNote}
    />
  );
}

function HighlightContent(props: ContentProps) {
  const { item, view, exactQuote, actions, announce, children, editing, noteShown } = props;
  const { panel, open, dismiss, unavailable } = editing;
  const [failed, fail] = useState<string | null>(null);
  const { reveal, show } = useReveal(view.items, noteShown);
  const spans = useSpanIndex(view.items);
  const { postLanguage } = item;
  const quoteLanguage = useCallback(
    ({ target }: Readonly<Highlight>) => languageOf(target.kind === "post" ? postLanguage : null),
    [postLanguage],
  );
  const { keep, remove } = useHighlightWrites(item.id, actions, {
    ...editing,
    announce,
    fail,
  });

  const failure = useMemo<Failure | null>(() => {
    if (failed !== null) return { text: failed, reloads: unavailable };

    return unavailable ? { text: SELECT_FAILED, reloads: true } : null;
  }, [failed, unavailable]);

  const api = useMemo<HighlightsApi>(
    () => ({
      items: view.items,
      spans,
      quoteLanguage,
      exactQuote,
      failure,
      reveal,
      keep,
      remove,
      open,
      dismiss,
      show,
    }),
    [
      view.items,
      spans,
      quoteLanguage,
      exactQuote,
      failure,
      reveal,
      keep,
      remove,
      open,
      dismiss,
      show,
    ],
  );

  return (
    <HighlightsContext value={api}>
      <PanelContext value={panel?.kind === "note" ? null : panel}>{children}</PanelContext>
      {panel?.kind === "note" ? <OwnNote {...props} panel={panel} /> : null}
    </HighlightsContext>
  );
}

type HighlightProps = Omit<ContentProps, "editing" | "noteShown">;

const READ_ONLY: Editing = {
  panel: null,
  shown: { current: null },
  unsaved: { current: null },
  open: NOTHING,
  closeNote: NOTHING,
  dismiss: NOTHING,
  reopen: NOTHING,
  unavailable: false,
};

function EditableHighlights(props: HighlightProps) {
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
