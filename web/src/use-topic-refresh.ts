import type { TopicItem, TopicPage } from "../../src/core/contract/topic-overview-contract.ts";
import { fetchTopicPage } from "./api.ts";
import { newerSaved, reaches } from "./list-paging.ts";
import { readThrough } from "./read-through.ts";
import { foundPage } from "./topic-state.ts";
import type { SetTopicState, TopicReady, TopicState } from "./topic-state.ts";
import { useHidden } from "./use-hidden.ts";
import { useLatest } from "./use-latest.ts";
import { usePolling } from "./use-polling.ts";
import type { Ticket } from "./use-ticket.ts";

function joined(shown: Readonly<TopicPage>, added: Readonly<TopicPage>): TopicPage {
  return { ...added, items: [...shown.items, ...added.items] };
}

async function freshRead(
  key: string,
  { last, signal }: Readonly<{ last: Readonly<TopicItem> | undefined; signal: AbortSignal }>,
) {
  const first = foundPage(await fetchTopicPage(key, null, signal));

  return first === null
    ? null
    : readThrough(first, {
        read: async (cursor) => foundPage(await fetchTopicPage(key, cursor, signal)),
        joined,
        covers: (shown) => reaches(newerSaved, shown, last),
      });
}

function applyRefresh(
  now: TopicState,
  { page, loaded }: Readonly<{ page: Readonly<TopicPage>; loaded: Readonly<TopicReady> }>,
): TopicState {
  const unchanged =
    now.status === "ready" &&
    now.more !== "loading" &&
    now.next === loaded.next &&
    now.items.length === loaded.items.length;

  return unchanged ? { ...now, ...page } : now;
}

export function useTopicRefresh(
  key: string,
  {
    setState,
    ticket,
    state,
  }: Readonly<{ setState: SetTopicState; ticket: Ticket; state: TopicState }>,
) {
  const latest = useLatest(state);
  const hidden = useHidden();
  const pending = state.status === "ready" && state.overview.state === "pending";
  const stale =
    state.status === "ready" &&
    state.items.some(({ id, image }) => image !== null && hidden.get(id) === "gone");

  usePolling(pending || stale, async () => {
    const loaded = latest.current;
    const signal = ticket.current();

    if (loaded.status !== "ready" || loaded.more === "loading") return;

    const page = await freshRead(key, { last: loaded.items.at(-1), signal }).catch(() => null);

    if (page !== null && !signal.aborted) {
      setState((now) => applyRefresh(now, { page, loaded }));
    }
  });
}
