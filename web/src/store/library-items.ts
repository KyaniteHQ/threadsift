import { replaceEqualDeep } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { isFiltered } from "../base/filters.ts";
import { fetchItem } from "./api.ts";
import { keepItems, knownItem, markOpened } from "./known-items.ts";
import {
  DETAILS,
  HIGHLIGHTS,
  LISTS,
  SEARCHES,
  TIDYINGS,
  WAITING,
  readAgain,
  readOnceMore,
} from "./queries.ts";
import type { Lists } from "./queries.ts";

export interface LibraryItems {
  readonly keep: (copy: Item, askedAt: number) => void;
  readonly take: (copy: Item, askedAt: number) => void;
  readonly saved: (item: Item, isNew: boolean, askedAt: number) => void;
  readonly opened: (id: number) => void;
  readonly confirm: (id: number) => Promise<void>;
  readonly reload: () => void;
  readonly reloadSearch: () => void;
  readonly seenAgain: () => void;
}

function looksSame(held: Readonly<Item>, copy: Readonly<Item>): boolean {
  const { wait, revision, opened } = held;

  return replaceEqualDeep(held, { ...held, ...copy, wait, revision, opened }) === held;
}

function placeOf({ source, digestTopicKey, tags, savedAt, postedAt }: Readonly<Item>): string {
  return JSON.stringify([source, digestTopicKey, tags, savedAt, postedAt]);
}

function withNewItem(lists: Readonly<Lists>, item: Item): Lists {
  const [first, ...pages] = lists.pages;
  const head = first?.head;

  if (first === undefined || head === null || head === undefined) return lists;
  if (isFiltered(head.filters) || head.filters.sort !== "saved-newest") return lists;
  if (first.items.some(({ id }) => id === item.id)) return lists;

  const { counts } = head;
  const sources = counts.sources.map((row) =>
    row.key === item.source ? { ...row, count: row.count + 1 } : row,
  );
  const counted = { ...head, counts: { ...counts, total: counts.total + 1, sources } };

  return {
    ...lists,
    pages: [{ ...first, items: [item, ...first.items], head: counted }, ...pages],
  };
}

export function createLibraryItems(client: QueryClient): LibraryItems {
  const keep = (copy: Item, askedAt: number) => {
    keepItems(client, [copy], askedAt);
  };

  const reload = () => {
    readOnceMore(client, LISTS);
    readOnceMore(client, HIGHLIGHTS);
  };

  const reloadSearch = () => {
    readOnceMore(client, SEARCHES);
  };

  const take = (copy: Item, askedAt: number) => {
    const held = knownItem(client, copy.id);

    keep(copy, askedAt);

    const now = knownItem(client, copy.id) ?? copy;

    if (held === undefined || placeOf(held) !== placeOf(now)) reload();
    else if (!looksSame(held, now)) reloadSearch();
  };

  return {
    keep,
    take,
    reload,
    reloadSearch,
    seenAgain: () => {
      for (const key of [LISTS, DETAILS, HIGHLIGHTS, WAITING.queryKey, TIDYINGS.queryKey]) {
        readAgain(client, key);
      }
    },
    saved: (item, isNew, askedAt) => {
      keep(item, askedAt);

      if (isNew) {
        client.setQueriesData<Lists>({ queryKey: LISTS }, (lists) =>
          lists === undefined ? lists : withNewItem(lists, item),
        );
        readAgain(client, LISTS);
        readOnceMore(client, HIGHLIGHTS);
      } else {
        reload();
      }
    },
    opened: (id) => {
      markOpened(client, id);
    },
    confirm: async (id) => {
      const askedAt = performance.now();
      const found = await fetchItem(id).catch(() => null);

      if (found === "gone") reload();
      else if (found !== null) take(found, askedAt);
    },
  };
}
