import { useCallback, useEffect, useRef, useState } from "react";

import { DAY_MS } from "../../src/core/contract/time-units.ts";
import type { XApiSettingsView } from "../../src/core/contract/x-api-contract.ts";
import type { XSettingsView } from "../../src/core/contract/x-settings-contract.ts";
import type { Loaded } from "./settings-load-types.ts";
import { usePolling } from "./use-polling.ts";
import { readSpend, readReader } from "./x-api.ts";
import type { XSectionView } from "./x-api.ts";

const CHECK_POLL_MS = 15_000;

function useFreshPart<Value>(initial: Value | null, read: (signal: AbortSignal) => Promise<Value>) {
  const [value, setValue] = useState<Value>();
  const pending = useRef<AbortController | null>(null);
  const apply = useCallback((part: Value) => {
    pending.current?.abort();
    setValue(() => part);
  }, []);
  const request = useCallback(() => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    return read(controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setValue(() => result);
        return null;
      },
      () => null,
    );
  }, [read]);
  useEffect(() => () => pending.current?.abort(), []);
  return { value: value ?? initial, apply, request };
}

export function useXSettings(initial: Loaded<XSectionView> | undefined) {
  const view = initial?.kind === "ready" ? initial.view : null;
  const {
    value: reader,
    apply: applyReader,
    request: refreshReader,
  } = useFreshPart<XSettingsView>(view, readReader);
  const {
    value: spend,
    apply: applySpend,
    request: refreshSpend,
  } = useFreshPart(view?.spend ?? null, readSpend);
  const patch = useCallback(
    (part: Readonly<XSettingsView | { spend: XApiSettingsView }>) => {
      if ("spend" in part) applySpend(part.spend);
      else applyReader(part);
    },
    [applySpend, applyReader],
  );
  const poll = useCallback(
    () => Promise.all([refreshReader(), refreshSpend()]),
    [refreshReader, refreshSpend],
  );
  const reload = useCallback(() => {
    void poll();
  }, [poll]);
  useXReload(reload);
  usePolling(
    spend?.check.manual.state === "running" || spend?.check.scheduled.state === "running",
    poll,
    CHECK_POLL_MS,
  );
  const x: Loaded<XSectionView> =
    reader && spend ? { kind: "ready", view: { ...reader, spend } } : { kind: "failed" };
  return {
    x: initial === undefined && x.kind !== "ready" ? undefined : x,
    patch,
    refreshReader,
    reload,
  };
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
          visible();
          schedule();
        },
        DAY_MS - (Date.now() % DAY_MS),
      );
    };
    schedule();
    window.addEventListener("focus", visible);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", visible);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [reload]);
}
