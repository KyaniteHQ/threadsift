import type { TopicItem, TopicPage } from "../../../src/core/contract/topic-overview-contract.ts";
import { newerSaved, reaches } from "../base/list-paging.ts";
import { readThrough } from "../base/read-through.ts";
import { useLatest } from "../base/use-latest.ts";
import { usePolling } from "../base/use-polling.ts";
import type { Ticket } from "../base/use-ticket.ts";
import { useHidden } from "../store/use-hidden.ts";
import { fetchTopicPage } from "./topic-api.ts";
import { foundPage } from "./topic-state.ts";
import type { SetTopicState, TopicState } from "./topic-state.ts";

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
      setState((now) => (now === loaded ? { ...loaded, ...page } : now));
    }
  });
}
