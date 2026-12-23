import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { Dispatch, RefObject, SetStateAction } from "react";

import type { HighlightsView } from "../../src/core/contract/highlight-contract.ts";
import type { ItemDetail } from "../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { fetchItemDetail, fetchRelatedPick } from "./api.ts";
import { useLoadedDatabase } from "./database-context.ts";
import { takeEarlyDetail } from "./item-detail-early.ts";
import { useLibraryStore } from "./library-store.ts";
import { useLatest } from "./use-latest.ts";
import { usePolling } from "./use-polling.ts";
import { useReadRevision } from "./use-read-revision.ts";
import type { ReaderControls } from "./use-reader-controls.ts";

export type Copy = "current" | "earlier" | "rereading";

export type DetailState =
  | { readonly status: "loading" }
  | { readonly status: "failed" }
  | {
      readonly status: "ready";
      readonly detail: ItemDetail;
      readonly copy: Copy;
      readonly answered: ItemDetail;
    };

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
  change: (detail: ItemDetail) => Readonly<{ revision: number; highlights?: HighlightsView }>,
): Answer | null {
  if (was?.state.status !== "ready") return was;

  const { detail } = was.state;

  return { id: was.id, state: { ...was.state, detail: { ...detail, ...change(detail) } } };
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
          revision: itemRevision ?? detail.revision,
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

function useVisibleAgain(reread: () => void): void {
  useEffect(() => {
    const visible = (): void => {
      if (!document.hidden) reread();
    };

    document.addEventListener("visibilitychange", visible);

    return () => {
      document.removeEventListener("visibilitychange", visible);
    };
  }, [reread]);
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

function useDetailRead(
  request: Readonly<{ id: number; refresh: string; attempt: number }>,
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
      } else if (edits.current === edited) {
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
  const { marks } = useLibraryStore();
  const { read, adopt } = useReadRevision(id, revision, marks.raised(id));
  const refresh = refreshKey({ revision: read, status, digestOutcome });

  const refreshAfterEdit = useCallback(
    (itemRevision: number | null) => {
      edits.current += 1;
      if (itemRevision !== null) adopt(itemRevision);
      reloadList();
    },
    [reloadList, adopt],
  );

  const noteSaved = useCallback(
    (itemRevision: number) => {
      adopt(itemRevision);
      setAnswer((was) => (was?.id === id ? changed(was, () => ({ revision: itemRevision })) : was));
      reloadSearch();
    },
    [id, adopt, reloadSearch],
  );

  const request = useMemo(() => ({ id, refresh, attempt }), [id, refresh, attempt]);

  useDetailRead(request, edits, { setAnswer, setAttempt, forget });

  const state: DetailState = answer?.id === id ? answer.state : LOADING;
  const actions = useActions(setAnswer, setAttempt, { refreshAfterEdit, noteSaved }, state);
  const { reload } = actions;

  useNewerRow(id, revision, state, confirm);
  useListDrop(id, listed, reload);
  useVisibleAgain(reload);
  useRelatedPick(id, state, { reread: reload, forget });

  return { state, actions };
}
