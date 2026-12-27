import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { Dispatch, RefObject, SetStateAction } from "react";

import type { HighlightsView } from "../../../src/core/contract/highlight-contract.ts";
import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { useLatest } from "../base/use-latest.ts";
import { usePolling, useVisibleAgain } from "../base/use-polling.ts";
import { useLoadedDatabase } from "../data/database-context.ts";
import { noteKey } from "../data/note-drafts.ts";
import { readBeforeSave } from "../data/save-memory.ts";
import type { ReaderControls } from "../frame/use-reader-controls.ts";
import { fetchItemDetail, fetchRelatedPick } from "../store/api.ts";
import { takeEarlyDetail } from "../store/item-detail-early.ts";
import { useLibraryStore } from "../store/library-store.ts";
import type { DetailState } from "./detail-state.ts";
import { useReadRevision } from "./use-read-revision.ts";
import { useShownDetail } from "./use-shown-detail.ts";

type Answer = Readonly<{ id: number; state: Exclude<DetailState, { status: "loading" }> }>;

export interface DetailActions {
  readonly retry: () => void;
  readonly reload: () => void;
  readonly editHighlights: (
    edit: (view: HighlightsView) => HighlightsView,
    itemRevision: number | null,
  ) => void;
  readonly noteSaved: (itemRevision: number) => void;
}

const LOADING: DetailState = { status: "loading" };

type Row = Readonly<Pick<Item, "id" | "revision" | "status" | "digestOutcome">>;

function refreshKey(item: Omit<Row, "id">): string {
  return [item.revision, item.status, item.digestOutcome].join("|");
}

const FAILED: Answer["state"] = { status: "failed" };

function ready(detail: ItemDetail): Answer["state"] {
  return { status: "ready", detail, copy: "current", answered: detail };
}

function rereading(was: Answer | null): Answer | null {
  return was?.state.status === "ready"
    ? { id: was.id, state: { ...was.state, copy: "rereading" } }
    : null;
}

function settled(was: Answer | null, id: number, state: Answer["state"]): Answer {
  if (was?.id !== id || was.state.status !== "ready") return { id, state };

  return state.status === "failed"
    ? { id, state: { ...was.state, copy: "earlier" } }
    : { id, state };
}

function changed(
  was: Answer | null,
  change: (
    detail: ItemDetail,
  ) => Readonly<Pick<ItemDetail, "revision"> & Partial<Pick<ItemDetail, "highlights">>>,
): Answer | null {
  if (was?.state.status !== "ready") return was;

  const { detail } = was.state;

  return { id: was.id, state: { ...was.state, detail: { ...detail, ...change(detail) } } };
}

function revisionAfter({ revision }: Readonly<ItemDetail>, edited: number): number {
  return edited <= revision + 1 ? edited : revision;
}

function holdsAllBefore(shown: DetailState, edited: number): boolean {
  return shown.status === "ready" && revisionAfter(shown.detail, edited) === edited;
}

function useActions(
  setAnswer: Dispatch<SetStateAction<Answer | null>>,
  setAttempt: Dispatch<SetStateAction<number>>,
  {
    refreshAfterEdit,
    noteSaved,
  }: Readonly<
    Pick<DetailActions, "noteSaved"> & { refreshAfterEdit: (itemRevision: number | null) => void }
  >,
  shown: DetailState,
): DetailActions {
  const busy = shown.status === "ready" && shown.copy === "rereading";

  const retry = useCallback(() => {
    if (busy) return;

    setAnswer(rereading);
    setAttempt((now) => now + 1);
  }, [busy, setAnswer, setAttempt]);

  const reload = useCallback(() => {
    setAttempt((now) => now + 1);
  }, [setAttempt]);

  const editHighlights = useCallback(
    (edit: (view: HighlightsView) => HighlightsView, itemRevision: number | null) => {
      refreshAfterEdit(itemRevision);
      setAnswer((was) =>
        changed(was, (detail) => ({
          highlights: edit(detail.highlights),
          revision: itemRevision === null ? detail.revision : revisionAfter(detail, itemRevision),
        })),
      );
    },
    [setAnswer, refreshAfterEdit],
  );

  return useMemo(
    () => ({ retry, reload, editHighlights, noteSaved }),
    [retry, reload, editHighlights, noteSaved],
  );
}

function useListDrop(id: number, listed: boolean | null, reread: () => void): void {
  const seen = useRef({ id, listed });

  useEffect(() => {
    const was = seen.current;

    if (was.id !== id) {
      seen.current = { id, listed };
    } else if (listed !== null) {
      seen.current = { id, listed };
      if (was.listed === true && !listed) reread();
    }
  }, [id, listed, reread]);
}

function useRelatedPick(
  id: number,
  shown: DetailState,
  { reread, forget }: Readonly<{ reread: () => void; forget: (id: number) => void }>,
): void {
  const answered = shown.status === "ready" ? shown.answered : null;
  const [ended, setEnded] = useState<ItemDetail | null>(null);
  const current = useLatest(answered);

  usePolling(answered?.relatedPending === true && answered !== ended, async (signal) => {
    const answer = await fetchRelatedPick(id, signal);

    if (signal.aborted || current.current !== answered) return;

    if (answer === "gone") {
      forget(id);
    } else if (!answer) {
      setEnded(answered);
      reread();
    }
  });
}

async function earlyDetail(
  database: string,
  request: Readonly<{ id: number; refresh: string }>,
): Promise<ItemDetail | null> {
  const answer = await takeEarlyDetail(database, request.id);

  if (answer === null || answer === "gone") return null;

  return refreshKey(answer) === request.refresh ? answer : null;
}

type ListControls = Pick<
  ReaderControls,
  "forget" | "reloadList" | "reloadSearch" | "listed" | "confirm"
>;

function useNewerRow(
  id: number,
  listed: number,
  shown: DetailState,
  confirm: ListControls["confirm"],
): void {
  const revision = shown.status === "ready" ? shown.detail.revision : listed;
  const newer = revision > listed ? revision : null;

  useEffect(() => {
    if (newer !== null) void confirm(id);
  }, [confirm, id, newer]);
}

function lacksSavedNote(database: string, found: ItemDetail | null, id: number): boolean {
  return found !== null && readBeforeSave(noteKey(database, id), found.revision);
}

function useDetailRead(
  request: Readonly<Parameters<typeof earlyDetail>[1] & { attempt: number }>,
  edits: Readonly<RefObject<number>>,
  {
    setAnswer,
    setAttempt,
    forget,
  }: Readonly<{
    setAnswer: Dispatch<SetStateAction<Answer | null>>;
    setAttempt: Dispatch<SetStateAction<number>>;
    forget: (id: number) => void;
  }>,
): void {
  const gone = useEffectEvent(forget);
  const database = useLoadedDatabase();

  useEffect(() => {
    const controller = new AbortController();
    const edited = edits.current;

    const read = async (): Promise<void> => {
      const found =
        (await earlyDetail(database, request)) ??
        (await fetchItemDetail(request.id, controller.signal).catch(() => null));

      if (controller.signal.aborted) return;

      if (found === "gone") {
        gone(request.id);
      } else if (edits.current === edited && !lacksSavedNote(database, found, request.id)) {
        const state = found === null ? FAILED : ready(found);

        setAnswer((was) => settled(was, request.id, state));
      } else {
        setAttempt((now) => now + 1);
      }
    };

    void read();

    return () => {
      controller.abort();
    };
  }, [database, request, edits, setAnswer, setAttempt]);
}

export function useItemDetail(
  { id, revision, status, digestOutcome }: Row,
  { forget, reloadList, reloadSearch, listed, confirm }: Readonly<ListControls>,
) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [attempt, setAttempt] = useState(0);
  const edits = useRef(0);
  const state: DetailState = answer?.id === id ? answer.state : LOADING;
  const current = useLatest(state);
  const { marks } = useLibraryStore();
  const { read, adopt } = useReadRevision(id, revision, marks.raised(id));
  const refresh = refreshKey({ revision: read, status, digestOutcome });

  const adoptEdit = useCallback(
    (itemRevision: number) => {
      edits.current += 1;
      adopt(itemRevision);
      if (!holdsAllBefore(current.current, itemRevision)) setAttempt((now) => now + 1);
    },
    [adopt, current],
  );

  const refreshAfterEdit = useCallback(
    (itemRevision: number | null) => {
      if (itemRevision === null) edits.current += 1;
      else adoptEdit(itemRevision);
      reloadList();
    },
    [reloadList, adoptEdit],
  );

  const noteSaved = useCallback(
    (itemRevision: number) => {
      adoptEdit(itemRevision);
      setAnswer((was) =>
        was?.id === id
          ? changed(was, (detail) => ({ revision: revisionAfter(detail, itemRevision) }))
          : was,
      );
      reloadSearch();
    },
    [id, adoptEdit, reloadSearch],
  );

  const request = useMemo(() => ({ id, refresh, attempt }), [id, refresh, attempt]);

  useDetailRead(request, edits, { setAnswer, setAttempt, forget });

  const actions = useActions(setAnswer, setAttempt, { refreshAfterEdit, noteSaved }, state);
  const { reload } = actions;

  useNewerRow(id, revision, state, confirm);
  useListDrop(id, listed, reload);
  useVisibleAgain(reload);
  useRelatedPick(id, state, { reread: reload, forget });

  return { state: useShownDetail(state), actions };
}
