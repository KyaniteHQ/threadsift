import { createContext, use, useState } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { placeAt } from "../base/address.ts";
import { useRoute } from "../base/navigate-context.ts";
import type { Place } from "../base/place.ts";
import { provided } from "../base/provided.ts";

type ArrivalEnd = "reached" | "absent" | "cancelled";

export interface Arrival {
  readonly place: Place | null;
  readonly waiting: () => boolean;
  readonly end: (how: ArrivalEnd) => void;
  readonly whenEnded: (then: (how: ArrivalEnd) => void) => void;
}

export const ArrivalContext = createContext<Arrival | null>(null);

function newArrival(place: Place | null): Arrival {
  let waiting = place !== null;
  let ended: (how: ArrivalEnd) => void = NOTHING;

  return {
    place,
    waiting: () => waiting,
    end: (how) => {
      waiting = false;
      ended(how);
    },
    whenEnded: (then) => {
      ended = then;
    },
  };
}

export const NO_ARRIVAL = newArrival(null);

export function useNewArrival(): Arrival {
  const { address, visit } = useRoute();

  const start = () => {
    const place = placeAt(address);

    return { visit, arrival: place === null ? NO_ARRIVAL : newArrival(place) };
  };

  const [held, setHeld] = useState(start);

  if (held.visit === visit) return held.arrival;

  const next = start();

  setHeld(next);

  return next.arrival;
}

export function useArrival(): Arrival {
  return provided(use(ArrivalContext), "useArrival");
}
