import { useCallback } from "react";

import type { XApiSettingsView } from "../../../src/core/contract/x-api-contract.ts";
import type { XSettingsView } from "../../../src/core/contract/x-settings-contract.ts";
import type { Loaded } from "../base/loaded.ts";
import { useReadAgain } from "../base/seen-again.ts";
import { usePolling } from "../base/use-polling.ts";
import { useFreshPart } from "./use-fresh-part.ts";
import { readSpend, readReader } from "./x-api.ts";
import type { XSectionView } from "./x-api.ts";

const CHECK_POLL_MS = 15_000;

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
  useReadAgain(reload);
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
