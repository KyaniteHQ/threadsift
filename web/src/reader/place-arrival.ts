import { createContext, use, useState } from "react";

import { placeAt } from "../base/address.ts";
import { useRoute } from "../base/navigate-context.ts";
import type { Place } from "../base/place.ts";
import { provided } from "../base/provided.ts";

export interface Arrival {
  readonly place: Place | null;
  readonly waiting: () => boolean;
  readonly end: () => void;
}

export const ArrivalContext = createContext<Arrival | null>(null);

function newArrival(place: Place | null): Arrival {
  let waiting = place !== null;

  return {
    place,
    waiting: () => waiting,
    end: () => {
      waiting = false;
    },
  };
}

const NO_ARRIVAL = newArrival(null);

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
