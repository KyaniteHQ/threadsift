import { useCallback, useLayoutEffect, useRef } from "react";

import type { Settings } from "../../design/system/settings-table.ts";
import { readStored } from "../../design/system/settings.ts";
import {
  InitialLookSchema,
  LookValuesSchema,
  sharedLook,
} from "../../src/core/contract/look-contract.ts";
import { READ_DEADLINE_MS, callOk, parsedFrom, patch, put } from "./calls.ts";

const PATH = "/api/settings/look";

type Values = Readonly<Record<string, string>>;

function synchronize(base: () => Settings, apply: (next: Settings) => void, signal: AbortSignal) {
  const options = { signal };
  const seed = sharedLook(base());
  const pending = new Map<string, string>();
  const read = () => parsedFrom("GET", PATH, LookValuesSchema, options);
  const adopt = (values: Values) => {
    if (!signal.aborted)
      apply(readStored(JSON.stringify({ ...base(), ...values, ...Object.fromEntries(pending) })));
  };
  const load = async () => {
    const stored = await read();
    const values = InitialLookSchema.safeParse(stored).success
      ? stored
      : await parsedFrom(put(READ_DEADLINE_MS), PATH, LookValuesSchema, { ...options, json: seed });
    adopt(values);
  };
  let queue = load().catch(() => {});
  async function write(values: Values) {
    if (signal.aborted) return;
    try {
      await callOk(patch(READ_DEADLINE_MS), PATH, {
        ...options,
        json: values,
      });
    } catch {
      forget(values);
      adopt(await read());
      return;
    }
    forget(values);
  }
  return (values: Values) => {
    for (const [key, value] of Object.entries(values)) pending.set(key, value);
    queue = queue.then(() => write(values)).catch(() => {});
  };

  function forget(values: Values) {
    for (const [key, value] of Object.entries(values)) {
      if (pending.get(key) === value) pending.delete(key);
    }
  }
}

export function useInstanceLook(
  database: string | null,
  base: () => Settings,
  apply: (next: Settings) => void,
) {
  const save = useRef<((values: Values) => void) | null>(null);
  useLayoutEffect(() => {
    const controller = new AbortController();
    save.current = database === null ? null : synchronize(base, apply, controller.signal);
    return () => {
      controller.abort();
      save.current = null;
    };
  }, [database, base, apply]);

  return useCallback((values: Values) => {
    if (Object.keys(values).length > 0) save.current?.(values);
  }, []);
}
