import { useCallback, useEffect, useRef, useState } from "react";

import { DAY_MS } from "../../src/core/contract/time-units.ts";
import type { XApiSettingsView } from "../../src/core/contract/x-api-contract.ts";
import type { XSettingsView } from "../../src/core/contract/x-settings-contract.ts";
import type { Loaded } from "./settings-load-types.ts";
import { readSpend, readReader } from "./x-api.ts";
import type { XSectionView } from "./x-api.ts";

function useFreshPart<Value>(initial: Value | null, read: (signal: AbortSignal) => Promise<Value>) {
  const [value, setValue] = useState<Value>();
  const pending = useRef<AbortController | null>(null);
  const apply = useCallback((part: Value) => {
    pending.current?.abort();
    setValue(() => part);
  }, []);
  const refresh = useCallback(() => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    void read(controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setValue(() => result);
        return null;
      },
      () => null,
    );
  }, [read]);
  useEffect(() => () => pending.current?.abort(), []);
  return { value: value ?? initial, apply, refresh };
}

export function useXSettings(initial: Loaded<XSectionView> | undefined) {
  const view = initial?.kind === "ready" ? initial.view : null;
  const {
    value: reader,
    apply: applyReader,
    refresh: refreshReader,
  } = useFreshPart<XSettingsView>(view, readReader);
  const {
    value: spend,
    apply: applySpend,
    refresh: refreshSpend,
  } = useFreshPart(view?.spend ?? null, readSpend);
  const patch = useCallback(
    (part: Readonly<XSettingsView | { spend: XApiSettingsView }>) => {
      if ("spend" in part) applySpend(part.spend);
      else applyReader(part);
    },
    [applySpend, applyReader],
  );
  const reload = useCallback(() => {
    refreshReader();
    refreshSpend();
  }, [refreshReader, refreshSpend]);
  useXReload(reload);
  const x: Loaded<XSectionView> =
    reader && spend ? { kind: "ready", view: { ...reader, spend } } : { kind: "failed" };
  return { x: initial === undefined ? undefined : x, patch, refreshReader, reload };
}

function useXReload(reload: () => void) {
  useEffect(() => {
    const visible = () => {
      if (document.visibilityState === "visible") reload();
    };
    let timer: number;
    const schedule = () => {
      timer = window.setTimeout(
        () => {
          reload();
          schedule();
        },
        DAY_MS - (Date.now() % DAY_MS),
      );
    };
    schedule();
    window.addEventListener("focus", reload);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", reload);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [reload]);
}
