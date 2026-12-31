import { useCallback, useEffect, useState } from "react";

import { DAY_MS } from "../../../src/core/contract/time-units.ts";
import type { XApiSettingsView } from "../../../src/core/contract/x-api-contract.ts";
import type { XSettingsView } from "../../../src/core/contract/x-settings-contract.ts";
import { viewOf } from "../base/loaded.ts";
import type { Loaded } from "../base/loaded.ts";
import { usePolling } from "../base/use-polling.ts";
import { useTicket } from "../base/use-ticket.ts";
import { readSpend, readReader } from "./x-api.ts";
import type { XSectionView } from "./x-api.ts";

const CHECK_POLL_MS = 15_000;

function useFreshPart<Value>(initial: Value | null, read: (signal: AbortSignal) => Promise<Value>) {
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

export function useXSettings(initial: Loaded<XSectionView> | undefined) {
  const view = viewOf(initial);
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
