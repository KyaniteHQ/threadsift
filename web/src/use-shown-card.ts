import { useCallback, useEffect, useState } from "react";

import type { Item } from "../../src/core/contract/item-wire.ts";
import type { ShareArrival } from "../../src/core/contract/share-address.ts";
import type { Shown } from "./paste-card.ts";
import type { ShareHandoff } from "./share-handoff.ts";

type SavedArrival = Extract<ShareArrival, { readonly kind: "saved" }>;

interface Prefilled {
  readonly value: string;
  readonly shown: Shown | null;
}

function prefilledBy(arrival: Readonly<ShareArrival> | null): Prefilled {
  if (arrival?.kind !== "prefill") {
    return { value: "", shown: null };
  }

  const { value, notice } = arrival;

  return {
    value,
    shown:
      notice === null ? null : { kind: "notice", key: notice, retry: null, url: value, seq: 0 },
  };
}

function sharedCard(arrival: SavedArrival | null, items: ReadonlyArray<Item>): Shown | null {
  const item = arrival === null ? undefined : items.find((each) => each.id === arrival.id);

  return arrival === null || item === undefined
    ? null
    : {
        kind: "item",
        itemId: item.id,
        known: arrival.refreshed,
        refreshed: arrival.refreshed,
        url: item.originalUrl,
        seq: 0,
      };
}

export function useShownCard(
  { arrival, release }: Readonly<ShareHandoff>,
  items: ReadonlyArray<Item>,
) {
  const [prefilled] = useState(() => prefilledBy(arrival));
  const [saved, setSaved] = useState(() => (arrival?.kind === "saved" ? arrival : null));
  const [own, setOwn] = useState(prefilled.shown);

  useEffect(() => {
    if (arrival?.kind === "saved") {
      release();
    }
  }, [arrival, release]);

  const show = useCallback((next: Shown | null) => {
    setSaved(null);
    setOwn(next);
  }, []);

  return { shown: own ?? sharedCard(saved, items), show, prefill: prefilled.value };
}
