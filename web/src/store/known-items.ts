import { queryOptions, skipToken } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";

import type { Item } from "../../../src/core/contract/item-wire.ts";

interface Copy {
  readonly item: Item;
  readonly askedAt: number;
}

export const KNOWN = queryOptions<ReadonlyArray<Copy>, Error, ReadonlyArray<Item>>({
  queryKey: ["known"],
  queryFn: skipToken,
  select: (copies) => copies.map(({ item }) => item),
});

export function newerCopy(held: Copy, copy: Copy): Copy {
  const ahead = copy.item.revision - held.item.revision || copy.askedAt - held.askedAt;
  const { item, askedAt } = ahead < 0 ? held : copy;
  const opened = held.item.opened || copy.item.opened;

  return { item: item.opened === opened ? item : { ...item, opened }, askedAt };
}

export function keepItems(client: QueryClient, items: ReadonlyArray<Item>, askedAt: number): void {
  client.setQueryData(KNOWN.queryKey, (known = []) => {
    const copies = new Map(known.map((copy) => [copy.item.id, copy]));

    for (const item of items) {
      const held = copies.get(item.id);
      const copy = { item, askedAt };

      copies.set(item.id, held === undefined ? copy : newerCopy(held, copy));
    }

    return [...copies.values()];
  });
}

export function markOpened(client: QueryClient, id: number): void {
  client.setQueryData(KNOWN.queryKey, (known) =>
    known?.map((copy) =>
      copy.item.id === id ? { ...copy, item: { ...copy.item, opened: true } } : copy,
    ),
  );
}

export function knownItem(client: QueryClient, id: number): Item | undefined {
  return client.getQueryData(KNOWN.queryKey)?.find(({ item }) => item.id === id)?.item;
}
