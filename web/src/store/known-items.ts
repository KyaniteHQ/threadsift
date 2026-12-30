import { queryOptions, skipToken } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";

import type { Item } from "../../../src/core/contract/item-wire.ts";

export const KNOWN = queryOptions<ReadonlyArray<Item>>({
  queryKey: ["known"],
  queryFn: skipToken,
});

export function newerCopy(held: Readonly<Item>, copy: Readonly<Item>): Item {
  const newest = copy.revision < held.revision ? held : copy;
  const opened = held.opened || copy.opened;

  return newest.opened === opened ? newest : { ...newest, opened };
}

function withCopies(known: ReadonlyArray<Item>, copies: ReadonlyArray<Item>): ReadonlyArray<Item> {
  const items = new Map(known.map((item) => [item.id, item]));

  for (const copy of copies) {
    const held = items.get(copy.id);

    items.set(copy.id, held === undefined ? copy : newerCopy(held, copy));
  }

  return [...items.values()];
}

export function keepItems(client: QueryClient, copies: ReadonlyArray<Item>): void {
  client.setQueryData(KNOWN.queryKey, (known = []) => withCopies(known, copies));
}

export function knownItem(client: QueryClient, id: number): Item | undefined {
  return client.getQueryData(KNOWN.queryKey)?.find((item) => item.id === id);
}
