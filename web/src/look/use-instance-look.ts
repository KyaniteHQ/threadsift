import { useCallback, useLayoutEffect, useRef, useState } from "react";

import type { LookValues, SharedKey } from "../../../src/core/contract/look-contract.ts";
import { openLookQueue } from "./look-queue.ts";
import type { LookQueue } from "./look-queue.ts";
import { cacheChoices } from "./look-storage.ts";

const NONE: ReadonlyArray<SharedKey> = [];

export function useInstanceLook(signedIn: boolean, show: (values: LookValues) => void) {
  const queue = useRef<LookQueue | null>(null);
  const [started, setStarted] = useState(false);
  const [unsaved, setUnsaved] = useState(NONE);
  if (!signedIn && started) setStarted(false);
  if (!signedIn && unsaved.length > 0) setUnsaved(NONE);

  useLayoutEffect(() => {
    const controller = new AbortController();
    const stop = (): void => {
      controller.abort();
      queue.current = null;
    };
    if (!signedIn) return stop;
    const { signal } = controller;
    const opened = openLookQueue({
      adopt: (values) => {
        cacheChoices(values);
        show({ ...values, ...opened.choices() });
      },
      changed: () => {
        setUnsaved(opened.unsaved());
        show(opened.choices());
      },
      signal,
    });
    queue.current = opened;
    show(opened.choices());
    void opened.started.finally(() => {
      if (!signal.aborted) setStarted(true);
    });

    return stop;
  }, [signedIn, show]);

  const pick = useCallback((values: LookValues) => {
    queue.current?.pick(values);
  }, []);
  const choices = useCallback((): LookValues => queue.current?.choices() ?? {}, []);

  return { pick, choices, unsaved, ready: !signedIn || started };
}
