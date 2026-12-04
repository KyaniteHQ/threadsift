import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { STORAGE_KEY } from "../../design/system/settings.ts";
import { knownLook, type LookValues, sharedKeys } from "../../src/core/contract/look-contract.ts";
import { initializeLook, readLook, saveLook } from "./look-api.ts";
import {
  cachedValues,
  pendingLook,
  pendingLookEntry,
  pendingLookPrefix,
  readCache,
} from "./look-storage.ts";
import { DATABASE_WRITE_DEADLINE_MS } from "./write-deadlines.ts";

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

function sender(
  database: string,
  memory: Readonly<Pick<Map<string, LookValues>, "entries" | "delete">>,
  signal: AbortSignal,
) {
  async function flush() {
    const entries = new Map(pendingLook(database).map(({ name, values }) => [name, values]));
    for (const [name, values] of memory.entries()) entries.set(name, values);
    await [...entries].reduce(async (previous, [name, values]) => {
      await previous;
      signal.throwIfAborted();
      await saveLook(values, signal);
      memory.delete(name);
      try {
        localStorage.removeItem(name);
      } catch {}
    }, Promise.resolve());
  }
  return async function send() {
    if ("locks" in navigator) {
      const wait = AbortSignal.any([signal, AbortSignal.timeout(DATABASE_WRITE_DEADLINE_MS)]);
      await navigator.locks.request(database + ".look", { signal: wait }, flush);
    } else await flush();
  };
}

function synchronize(
  database: string,
  adopt: (values: LookValues) => void,
  signal: AbortSignal,
  ready: () => void,
) {
  const { start, picked } = changesDuringRead(database, signal);
  const memory = new Map<string, LookValues>();
  const send = sender(database, memory, signal);
  async function load() {
    await send();
    const stored = await readLook(signal);
    const seed = knownLook(start);
    const values = sharedKeys.some((key) => seed[key] !== undefined && !Object.hasOwn(stored, key))
      ? await initializeLook(seed, signal)
      : knownLook(stored);
    const current = cachedValues(readCache());
    if (!signal.aborted)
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
    queue = queue.then(send).catch(() => {});
  };
}

export function useInstanceLook(database: string | null, adopt: (values: LookValues) => void) {
  const [loaded, setLoaded] = useState<string | null>(null);
  if (loaded !== null && loaded !== database) setLoaded(null);
  const save = useRef<((values: LookValues) => void) | null>(null);
  useLayoutEffect(() => {
    const controller = new AbortController();
    save.current =
      database === null
        ? null
        : synchronize(database, adopt, controller.signal, () => {
            setLoaded(database);
          });
    return () => {
      controller.abort();
      save.current = null;
    };
  }, [database, adopt]);

  const pick = useCallback((values: LookValues) => {
    if (Object.keys(values).length > 0) save.current?.(values);
  }, []);
  return { save: pick, ready: database === null || loaded === database };
}
