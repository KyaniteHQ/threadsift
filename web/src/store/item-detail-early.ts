import { useEffect, useRef } from "react";

import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { useLoadedDatabase } from "../data/database-context.ts";
import { fetchItemDetail } from "./api.ts";
import { useLibraryStore } from "./library-store.ts";

type EarlyAnswer = ItemDetail | "gone" | null;

interface EarlyRead {
  readonly database: string;
  readonly id: number;
  readonly answer: Promise<EarlyAnswer>;
}

let early: EarlyRead | null = null;

export function takeEarlyDetail(database: string, id: number): Promise<EarlyAnswer> | null {
  const taken = early;

  if (taken?.id !== id || taken.database !== database) return null;

  early = null;

  return taken.answer;
}

export function useEarlyDetail(openId: number | null): void {
  const database = useLoadedDatabase();
  const { noteWrites } = useLibraryStore();
  const arrived = useRef(false);

  useEffect(() => {
    if (arrived.current || openId === null) {
      arrived.current = true;

      return NOTHING;
    }

    arrived.current = true;

    const controller = new AbortController();
    const answer = noteWrites
      .quiet(openId)
      .then(() => fetchItemDetail(openId, controller.signal))
      .catch(() => null);

    early = { database, id: openId, answer };

    return () => {
      controller.abort();
      early = null;
    };
  }, [database, noteWrites, openId]);
}
