import { useCallback, useEffect, useRef, useState } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import type { ShareArrival } from "../../../src/core/contract/share-address.ts";
import { useRoute } from "../base/navigate-context.ts";
import type { Shown } from "./shown.ts";

function prefilledCard({
  value: url,
  notice: key,
}: Extract<ShareArrival, { readonly kind: "prefill" }>): Shown | null {
  return key === null
    ? null
    : { kind: "notice", key, origin: "field", target: { kind: "paste", url }, at: null, seq: 0 };
}

function savedCard({ id: itemId, originalUrl: url }: Readonly<Item>): Shown {
  return { kind: "item", itemId, change: "added", url, seq: 0 };
}

interface Taken {
  readonly visit: number | null;
  readonly filled: boolean;
}

export function useShownCard(items: ReadonlyArray<Item>) {
  const { arrival, visit, deliver, hold } = useRoute();
  const [value, setValue] = useState("");
  const [shown, setShown] = useState<Shown | null>(null);
  const [taken, setTaken] = useState<Taken>({ visit: null, filled: false });
  const here = taken.visit === visit;
  const filled = here && taken.filled;

  if (arrival !== null && !here) {
    if (arrival.kind === "prefill") {
      const free = value === "" || value === arrival.value;
      setTaken({ visit, filled: free });

      if (free) {
        setValue(arrival.value);
        setShown(prefilledCard(arrival));
      }
    }

    const saved =
      arrival.kind === "saved" ? items.find((item) => item.id === arrival.id) : undefined;

    if (saved !== undefined) {
      setTaken({ visit, filled: false });
      setShown(savedCard(saved));
    }
  }

  useEffect(() => {
    if (arrival?.kind === "saved" && here) deliver(visit);
    if (arrival?.kind === "prefill" && filled) hold(visit);
  }, [arrival, deliver, filled, here, hold, visit]);

  const release = useCallback(() => {
    if (filled) deliver(visit);
  }, [deliver, filled, visit]);

  const sequence = useRef(0);
  const numbered = useCallback(() => {
    sequence.current += 1;

    return sequence.current;
  }, []);

  return { shown, setShown, numbered, value, setValue, release };
}
