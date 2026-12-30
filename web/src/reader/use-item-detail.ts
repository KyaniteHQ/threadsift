import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef } from "react";

import type { HighlightsView } from "../../../src/core/contract/highlight-contract.ts";
import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { usePolling } from "../base/use-polling.ts";
import { fetchRelatedPick } from "../store/api.ts";
import type { Hidden } from "../store/deletions.ts";
import type { LibraryItems } from "../store/library-items.ts";
import { useLibraryStore } from "../store/library-store.ts";
import { detailQuery, readAgain } from "../store/queries.ts";
import { useHidden } from "../store/use-hidden.ts";
import type { DetailState } from "./detail-state.ts";

export interface DetailActions {
  readonly retry: () => void;
  readonly reload: () => void;
  readonly editHighlights: (
    edit: (view: HighlightsView) => HighlightsView,
    itemRevision: number | null,
  ) => void;
  readonly noteSaved: (itemRevision: number) => void;
}

type Row = Readonly<Pick<Item, "id" | "revision" | "status" | "digestOutcome">>;

function versionOf({ revision, status, digestOutcome }: Omit<Row, "id">): string {
  return [revision, status, digestOutcome].join("|");
}

function withoutHidden(detail: ItemDetail | null, hidden: Hidden): ItemDetail | null {
  if (detail?.related.some(({ id }) => hidden.has(id)) !== true) return detail;

  return { ...detail, related: detail.related.filter(({ id }) => !hidden.has(id)) };
}

function useAgreement(
  row: Row,
  detail: ItemDetail | null,
  reread: () => void,
  confirm: LibraryItems["confirm"],
): void {
  const { id, revision } = row;
  const shown = detail?.revision ?? revision;
  const listed = versionOf(row);
  const read = detail === null ? listed : versionOf(detail);

  useEffect(() => {
    if (shown > revision) void confirm(id);
    else if (listed !== read) reread();
  }, [confirm, id, listed, read, reread, revision, shown]);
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
  pending: boolean,
  { reread, forget }: Readonly<{ reread: () => void; forget: (id: number) => void }>,
): void {
  usePolling(pending, async (signal) => {
    const answer = await fetchRelatedPick(id, signal);

    if (signal.aborted) return;
    if (answer === "gone") forget(id);
    else if (!answer) reread();
  });
}

export function useItemDetail(row: Row, listed: boolean | null) {
  const { id } = row;
  const client = useQueryClient();
  const { items, noteWrites, forget } = useLibraryStore();
  const hidden = useHidden();
  const query = useMemo(() => detailQuery(id, noteWrites.quiet), [id, noteWrites]);
  const { queryKey } = query;
  const read = useQuery(query);
  const { data, isError, refetch } = read;
  const rereading = isError && read.isFetching;
  const detail = data === undefined || data === "gone" ? null : data;
  const shown = useMemo(() => withoutHidden(detail, hidden), [detail, hidden]);

  const reload = useCallback(() => {
    readAgain(client, queryKey);
  }, [client, queryKey]);

  const retry = useCallback(() => {
    void refetch({ cancelRefetch: false });
  }, [refetch]);

  const edited = useCallback(
    (itemRevision: number | null, change: (detail: ItemDetail) => ItemDetail) => {
      const held = client.getQueryData(queryKey);

      if (held === undefined || held === "gone") return;

      const { revision } = held;
      const follows = itemRevision === null || itemRevision <= revision + 1;
      const reading = client.isFetching({ queryKey }) > 0;

      client.setQueryData(queryKey, {
        ...change(held),
        revision: follows ? (itemRevision ?? revision) : revision,
      });

      if (reading || !follows) reload();
    },
    [client, queryKey, reload],
  );

  const actions = useMemo(
    (): DetailActions => ({
      reload,
      retry,
      editHighlights: (edit, itemRevision) => {
        edited(itemRevision, (held) => ({ ...held, highlights: edit(held.highlights) }));
        items.reload();
      },
      noteSaved: (itemRevision) => {
        edited(itemRevision, (held) => held);
        items.reloadSearch();
      },
    }),
    [edited, items, reload, retry],
  );

  const left = useEffectEvent(forget);

  useEffect(() => {
    if (data === "gone") left(id);
  }, [data, id]);

  useAgreement(row, detail, reload, items.confirm);
  useListDrop(id, listed, reload);
  useRelatedPick(id, detail?.relatedPending ?? false, { reread: retry, forget });

  const state = useMemo((): DetailState => {
    if (shown === null) return { status: isError ? "failed" : "loading" };
    if (!isError) return { status: "ready", detail: shown, copy: "current" };

    return { status: "ready", detail: shown, copy: rereading ? "rereading" : "earlier" };
  }, [isError, rereading, shown]);

  return { state, actions };
}
