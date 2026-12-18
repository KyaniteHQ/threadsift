import { useEffect, useRef } from "react";

import type { ItemDetail } from "../../src/core/contract/item-detail-wire.ts";
import { fetchItemDetail } from "./api.ts";

type EarlyAnswer = ItemDetail | "gone" | null;

let early: Readonly<{ id: number; answer: Promise<EarlyAnswer> }> | null = null;

export function takeEarlyDetail(id: number): Promise<EarlyAnswer> | null {
  const taken = early;

  early = null;

  return taken?.id === id ? taken.answer : null;
}

export function useEarlyDetail(openId: number | null): void {
  const arrival = useRef(openId);

  useEffect(() => {
    const id = arrival.current;
    const controller = new AbortController();

    if (id !== null) {
      early = { id, answer: fetchItemDetail(id, controller.signal).catch(() => null) };
    }

    return () => {
      controller.abort();
      early = null;
    };
  }, []);
}
