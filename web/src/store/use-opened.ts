import { useEffect } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { useLoadedDatabase, useVisitor } from "../data/database-context.ts";
import { putOpened } from "./api.ts";
import { useLibraryStore } from "./library-store.ts";

export function useOpened(item: Readonly<Item> | null): void {
  const visitor = useVisitor();
  const database = useLoadedDatabase();
  const { items } = useLibraryStore();
  const id = item === null || item.opened || visitor ? null : item.id;

  useEffect(() => {
    const send = async (unopened: number): Promise<void> => {
      if (await putOpened(unopened, database).catch(() => false)) items.opened(unopened);
    };

    if (id !== null) void send(id);
  }, [database, id, items]);
}
