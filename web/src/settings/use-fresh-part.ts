import { useCallback, useState } from "react";

import type { Loaded } from "../base/loaded.ts";
import { useReadAgain } from "../base/seen-again.ts";
import { useTicket } from "../base/use-ticket.ts";

export type ReadPart<Value> = (signal: AbortSignal) => Promise<Value>;

export function useFreshPart<Value>(initial: Value | null, read: ReadPart<Value>) {
  const [value, setValue] = useState<Value>();
  const ticket = useTicket();
  const apply = useCallback(
    (part: Value) => {
      ticket.take();
      setValue(() => part);
    },
    [ticket],
  );
  const request = useCallback(() => {
    const signal = ticket.take();
    return read(signal).then(
      (result) => {
        if (!signal.aborted) setValue(() => result);
        return null;
      },
      () => null,
    );
  }, [ticket, read]);
  return { value: value ?? initial, apply, request };
}

export function useFreshSection<Value>(initial: Loaded<Value> | undefined, read: ReadPart<Value>) {
  const { value, apply, request } = useFreshPart(
    initial?.kind === "ready" ? initial.view : null,
    read,
  );

  const readAgain = useCallback(() => {
    void request();
  }, [request]);

  useReadAgain(readAgain);

  return { view: value, apply };
}
