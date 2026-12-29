import { useCallback, useEffect, useState } from "react";

import type { Overview, TopicPage } from "../../../src/core/contract/topic-overview-contract.ts";
import type { Route } from "../base/routing.ts";
import { useGuard } from "../base/use-form.ts";
import { useLatest } from "../base/use-latest.ts";
import { useTicket } from "../base/use-ticket.ts";
import type { Ticket } from "../base/use-ticket.ts";
import { useLoadedDatabase } from "../data/database-context.ts";
import { fetchTopicPage, retryTopicOverview } from "./topic-api.ts";
import { foundPage } from "./topic-state.ts";
import type { HeldTopic, SetTopicState, TopicReady, TopicState } from "./topic-state.ts";
import { useCanonicalAddress } from "./use-canonical-address.ts";
import { useTopicRefresh } from "./use-topic-refresh.ts";

const LOADING: TopicState = { status: "loading" };

const FAILED: TopicState = { status: "failed" };

const MISSING: TopicState = { status: "missing" };

function failedRead(now: TopicState, key: string): TopicState {
  return now.status === "ready" && now.topic.key === key
    ? {
        ...now,
        overview: { ...now.overview, state: "failed" },
        more: now.more === "loading" ? "failed" : now.more,
      }
    : FAILED;
}

function readyFrom(page: Readonly<TopicPage>): TopicReady {
  return { status: "ready", ...page, more: "idle" };
}

function attempt(key: string, cursor: string | null, signal: AbortSignal) {
  return fetchTopicPage(key, cursor, signal).catch(() => null);
}

function appended(now: TopicState, page: Readonly<TopicPage> | null): TopicState {
  if (now.status !== "ready") return now;

  return page === null
    ? { ...now, more: "failed" }
    : { ...now, items: [...now.items, ...page.items], next: page.next, more: "idle" };
}

function useFirstRead(key: string, setState: SetTopicState, ticket: Ticket) {
  return useCallback(async () => {
    const signal = ticket.take();
    const read = await attempt(key, null, signal);

    if (signal.aborted) return;

    if (read === null) setState((now) => failedRead(now, key));
    else setState(read.outcome === "missing" ? MISSING : readyFrom(read.page));
  }, [key, setState, ticket]);
}

function useLoadMore(key: string, { setState, ticket, state }: Readonly<HeldTopic>) {
  const latest = useLatest(state);

  return useCallback((): boolean => {
    const current = latest.current;

    if (current.status !== "ready" || current.next === null || current.more === "loading") {
      return false;
    }

    const signal = ticket.take();
    setState({ ...current, more: "loading" });

    void attempt(key, current.next, signal).then((read) => {
      if (!signal.aborted) setState((now) => appended(now, foundPage(read)));

      return read;
    });

    return true;
  }, [key, latest, setState, ticket]);
}

function useWriteOverview(
  key: string,
  {
    setState,
    state,
    reload,
  }: Readonly<{ setState: SetTopicState; state: TopicState; reload: () => Promise<void> }>,
) {
  const { guard } = useGuard();
  const database = useLoadedDatabase();
  const [refusedFor, setRefusedFor] = useState<Overview | null>(null);
  const latest = useLatest(state);

  const write = useCallback((): void => {
    guard(async () => {
      setRefusedFor(null);

      const settle = (retry: Awaited<ReturnType<typeof retryTopicOverview>>): Promise<void> => {
        switch (retry.kind) {
          case "started":
            setState((now) =>
              now.status === "ready" ? { ...now, overview: retry.overview } : now,
            );

            return Promise.resolve();
          case "restoring":
            if (latest.current.status === "ready") setRefusedFor(latest.current.overview);

            return Promise.resolve();
          case "refused":
            return reload();
          default:
            return retry satisfies never;
        }
      };

      try {
        await settle(await retryTopicOverview(key, database));
      } catch {
        await reload();
      }
    });
  }, [guard, database, key, latest, reload, setState]);

  return { write, refused: state.status === "ready" && state.overview === refusedFor };
}

export function useTopicPage(key: string, route: Pick<Route, "replace" | "visit">) {
  const [state, setState] = useState<TopicState>(LOADING);
  const ticket = useTicket();
  const first = useFirstRead(key, setState, ticket);
  const loadMore = useLoadMore(key, { setState, ticket, state });
  const { write: writeOverview, refused: writeRefused } = useWriteOverview(key, {
    setState,
    state,
    reload: first,
  });

  useEffect(() => {
    void first();
  }, [first]);

  const retry = useCallback((): void => {
    setState((now) => (now.status === "ready" ? now : LOADING));
    void first();
  }, [first]);

  useTopicRefresh(key, { setState, ticket, state });
  useCanonicalAddress(state.status === "ready" ? state.topic.key : null, key, route);

  return { state, retry, loadMore, writeOverview, writeRefused };
}
