import { useEffect } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { useLoadedDatabase, useVisitor } from "../data/database-context.ts";
import { putOpened } from "./api.ts";

export function useOpened(item: Readonly<Item> | null, markOpened: (id: number) => void): void {
  const visitor = useVisitor();
  const database = useLoadedDatabase();
  const id = item === null || item.opened || visitor ? null : item.id;

  useEffect(() => {
    const send = async (unopened: number): Promise<void> => {
      if (await putOpened(unopened, database).catch(() => false)) markOpened(unopened);
    };

    if (id !== null) void send(id);
  }, [database, id, markOpened]);
}
