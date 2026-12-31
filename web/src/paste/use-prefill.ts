import { useCallback, useEffect, useState } from "react";

import type { Prefill } from "../base/address.ts";
import { useRoute } from "../base/navigate-context.ts";
import type { Shown } from "./shown.ts";

function prefilledNotice({ value: url, notice: key }: Prefill): Shown | null {
  return key === null
    ? null
    : { kind: "notice", key, origin: "field", target: { kind: "paste", url } };
}

interface Taken {
  readonly visit: number | null;
  readonly filled: boolean;
}

export function usePrefill() {
  const { arrival, visit, deliver, hold } = useRoute();
  const [value, setValue] = useState("");
  const [shown, setShown] = useState<Shown | null>(null);
  const [taken, setTaken] = useState<Taken>({ visit: null, filled: false });
  const here = taken.visit === visit;
  const filled = here && taken.filled;

  if (arrival !== null && !here) {
    const free = value === "" || value === arrival.value;
    setTaken({ visit, filled: free });

    if (free) {
      setValue(arrival.value);
      setShown(prefilledNotice(arrival));
    }
  }

  useEffect(() => {
    if (arrival !== null && filled) hold(visit);
  }, [arrival, filled, hold, visit]);

  const release = useCallback(() => {
    if (filled) deliver(visit);
  }, [deliver, filled, visit]);

  return { shown, setShown, value, setValue, release };
}
