import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { STORAGE_KEY } from "../../design/system/settings.ts";
import { knownLook, sharedKeys } from "../../src/core/contract/look-contract.ts";
import type { LookValues } from "../../src/core/contract/look-contract.ts";
import { READ_DEADLINE_MS } from "./calls.ts";
import { initializeLook, readLook, saveLook } from "./look-api.ts";
import {
  cachedValues,
  inChoiceOrder,
  movePendingLook,
  pendingLook,
  pendingLookEntry,
  pendingLookPrefix,
  readCache,
} from "./look-storage.ts";
import { changeStorage } from "./storage-change.ts";

function changesDuringRead(database: string, signal: AbortSignal) {
  const picked = new Set<string>();
  const start = cachedValues(readCache());
  window.addEventListener(
    "storage",
    (event) => {
      if (event.key !== null && event.key.startsWith(pendingLookPrefix(database))) {
        for (const key of Object.keys(knownLook(cachedValues(event.newValue)))) picked.add(key);
      }
      if (event.key !== STORAGE_KEY) return;
      const before = cachedValues(event.oldValue);
      const after = cachedValues(event.newValue);
      for (const key of sharedKeys) if (before[key] !== after[key]) picked.add(key);
    },
    { signal },
  );
  return { start, picked };
}

async function send(
  database: string,
  memory: Readonly<Pick<Map<string, LookValues>, "entries" | "delete">>,
  signal: AbortSignal,
) {
  async function flush() {
    const stored = pendingLook(database).map(({ name, values }) => [name, values] as const);
    await inChoiceOrder([...stored, ...memory.entries()]).reduce(
      async (previous, [name, values]) => {
        await previous;
        signal.throwIfAborted();
        await saveLook(values, signal);
        memory.delete(name);
        changeStorage(() => {
          localStorage.removeItem(name);
        });
      },
      Promise.resolve(),
    );
  }
  if ("locks" in navigator) {
    await navigator.locks.request(database + ".look", { signal }, flush);
  } else await flush();
}

function synchronize(
  database: string,
  memory: Readonly<Pick<Map<string, LookValues>, "entries" | "delete" | "set">>,
  adopt: (values: LookValues) => void,
  { signal, ready }: Readonly<{ signal: AbortSignal; ready: () => void }>,
) {
  const startup = AbortSignal.any([signal, AbortSignal.timeout(READ_DEADLINE_MS)]);
  const { start, picked } = changesDuringRead(database, signal);
  async function load() {
    await send(database, memory, startup);
    const stored = await readLook(startup);
    const seed = knownLook(start);
    const values = sharedKeys.some((key) => seed[key] !== undefined && !Object.hasOwn(stored, key))
      ? await initializeLook(seed, startup)
      : knownLook(stored);
    const current = cachedValues(readCache());
    if (!startup.aborted) {
      adopt(
        Object.fromEntries(
          sharedKeys
            .filter(
              (key) => !picked.has(key) && current[key] === start[key] && values[key] !== undefined,
            )
            .map((key) => [key, values[key]]),
        ),
      );
    }
  }
  let queue = load()
    .catch(() => {})
    .finally(() => {
      if (!signal.aborted) ready();
    });
  return (values: LookValues) => {
    const entry = pendingLookEntry(database, values);
    for (const key of Object.keys(values)) picked.add(key);
    try {
      localStorage.setItem(entry.name, entry.value);
    } catch {
      memory.set(entry.name, values);
    }
    queue = queue.then(() => send(database, memory, signal)).catch(() => {});
  };
}

export function useInstanceLook(database: string | null, adopt: (values: LookValues) => void) {
  const [loaded, setLoaded] = useState<string | null>(null);
  if (loaded !== null && loaded !== database) setLoaded(null);
  const save = useRef<((values: LookValues) => void) | null>(null);
  const synced = useRef<string | null>(null);
  const [memory] = useState(() => new Map<string, LookValues>());
  useLayoutEffect(() => {
    const controller = new AbortController();
    const previous = synced.current;
    if (database === null) memory.clear();
    else if (previous !== null && previous !== database) {
      movePendingLook(previous, database, memory);
    }
    synced.current = database;
    save.current =
      database === null
        ? null
        : synchronize(database, memory, adopt, {
            signal: controller.signal,
            ready: () => {
              setLoaded(database);
            },
          });
    return () => {
      controller.abort();
      save.current = null;
    };
  }, [database, adopt, memory]);

  const pick = useCallback((values: LookValues) => {
    if (Object.keys(values).length > 0) save.current?.(values);
  }, []);
  return { save: pick, ready: database === null || loaded === database };
}
