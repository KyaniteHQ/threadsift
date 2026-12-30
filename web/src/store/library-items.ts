import { replaceEqualDeep } from "@tanstack/react-query";
import type { InfiniteData, QueryClient } from "@tanstack/react-query";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { isFiltered } from "../base/filters.ts";
import { fetchItem } from "./api.ts";
import { keepItems, knownItem } from "./known-items.ts";
import { LISTS, SEARCHES, readAgain } from "./queries.ts";
import type { ListPage } from "./queries.ts";

type Lists = InfiniteData<ListPage, string>;

export interface LibraryItems {
  readonly keep: (copy: Item) => void;
  readonly take: (copy: Item) => void;
  readonly saved: (item: Item, isNew: boolean) => void;
  readonly opened: (id: number) => void;
  readonly confirm: (id: number) => Promise<void>;
  readonly reload: () => void;
  readonly reloadSearch: () => void;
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
  const keep = (copy: Item) => {
    keepItems(client, [copy]);
  };

  const reload = () => {
    readAgain(client, LISTS);
  };

  const reloadSearch = () => {
    readAgain(client, SEARCHES);
  };

  const take = (copy: Item) => {
    const held = knownItem(client, copy.id);

    keep(copy);

    const now = knownItem(client, copy.id) ?? copy;

    if (held === undefined || placeOf(held) !== placeOf(now)) reload();
    else if (!looksSame(held, now)) reloadSearch();
  };

  return {
    keep,
    take,
    reload,
    reloadSearch,
    saved: (item, isNew) => {
      keep(item);

      if (isNew) {
        client.setQueriesData<Lists>({ queryKey: LISTS }, (lists) =>
          lists === undefined ? lists : withNewItem(lists, item),
        );
      }

      reload();
    },
    opened: (id) => {
      const item = knownItem(client, id);

      if (item !== undefined) keep({ ...item, opened: true });
    },
    confirm: async (id) => {
      const found = await fetchItem(id).catch(() => null);

      if (found === "gone") reload();
      else if (found !== null) take(found);
    },
  };
}
