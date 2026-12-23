import { z } from "zod";

import { READ_DEADLINE_MS, callOk, parsedFrom, patch, post } from "../web/src/calls.ts";
import { changeStorage, readStorage } from "../web/src/storage-change.ts";
import { DATABASE_WRITE_DEADLINE_MS } from "../web/src/write-deadlines.ts";

export const PREVIOUS_STYLES = ["library", "broadsheet", "workbench"] as const;

const OFF_ON = ["off", "on"] as const;

const choices = z.strictObject({
  theme: z.enum(["light", "dark", "sepia", "system"]),
  style: z.enum(PREVIOUS_STYLES),
  font: z.enum(["library", "broadsheet", "workbench", "atkinson"]),
  accent: z.enum(["cobalt", "rust", "moss", "iris", "teal"]),
  density: z.enum(["compact", "comfortable"]),
  images: z.enum(OFF_ON),
  width: z.enum(["narrow", "medium", "wide"]),
  justify: z.enum(OFF_ON),
  hyphenation: z.enum(OFF_ON),
});

const DEFAULTS = {
  theme: "light",
  style: "library",
  font: "library",
  accent: "moss",
  density: "compact",
  images: "on",
  width: "medium",
  justify: "off",
  hyphenation: "off",
} as const;

export const PreviousLook = choices.partial();
type PreviousValues = Readonly<Partial<z.infer<typeof choices>>>;

const LookRecord = z.record(z.string(), z.unknown());
const sharedKeys = choices.keyof().options;
const STORAGE_KEY = "threadsift.settings";
const PATH = "/api/settings/look";

export function previousKnown(values: Readonly<z.infer<typeof LookRecord>>): PreviousValues {
  return Object.fromEntries(
    sharedKeys.flatMap((key) => {
      const value = choices.shape[key].safeParse(values[key]);
      return value.success ? [[key, value.data] as const] : [];
    }),
  );
}

export function previousStored(rows: ReadonlyMap<string, string>): PreviousValues {
  return Object.fromEntries(
    sharedKeys.flatMap((key) => {
      const stored = rows.get(key);
      if (stored === undefined) return [];
      const parsed = choices.shape[key].safeParse(stored);
      return [[key, parsed.success ? parsed.data : DEFAULTS[key]] as const];
    }),
  );
}

function cachedValues(text: string | null) {
  return readStorage(() => LookRecord.parse(JSON.parse(text ?? "{}")), {});
}

function readCache(): string | null {
  return readStorage(() => localStorage.getItem(STORAGE_KEY), null);
}

function prefixOf(database: string): string {
  return `threadsift.pending-look.${database}.`;
}

function pendingEntry(database: string, values: PreviousValues) {
  const stamp = Math.floor((performance.timeOrigin + performance.now()) * 1000);
  const nonce = crypto.getRandomValues(new Uint32Array(2)).join("-");
  return {
    name: `${prefixOf(database)}${String(stamp)}-${nonce}`,
    value: JSON.stringify(previousKnown(values)),
  };
}

function choiceStamp(name: string): string {
  return name.slice(name.lastIndexOf(".") + 1);
}

function pending(database: string) {
  return readStorage(
    () =>
      Object.keys(localStorage)
        .filter((name) => name.startsWith(prefixOf(database)))
        .toSorted()
        .map((name) => [name, previousKnown(cachedValues(localStorage.getItem(name)))] as const),
    [],
  );
}

function changesDuringRead(database: string, signal: AbortSignal) {
  const picked = new Set<string>();
  const start = cachedValues(readCache());
  window.addEventListener(
    "storage",
    (event) => {
      if (event.key !== null && event.key.startsWith(prefixOf(database))) {
        for (const key of Object.keys(previousKnown(cachedValues(event.newValue)))) picked.add(key);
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

type Memory = Readonly<Pick<Map<string, PreviousValues>, "entries" | "delete" | "set">>;

async function send(database: string, memory: Memory, signal: AbortSignal) {
  async function flush() {
    await [...pending(database), ...memory.entries()]
      .toSorted(([one], [other]) => choiceStamp(one).localeCompare(choiceStamp(other)))
      .reduce(async (previous, [name, json]) => {
        await previous;
        signal.throwIfAborted();
        await callOk(patch(DATABASE_WRITE_DEADLINE_MS), PATH, { json, signal });
        memory.delete(name);
        changeStorage(() => {
          localStorage.removeItem(name);
        });
      }, Promise.resolve());
  }
  if ("locks" in navigator) {
    await navigator.locks.request(`${database}.look`, { signal }, flush);
  } else await flush();
}

export function openPreviousQueue(
  database: string,
  adopt: (values: PreviousValues) => void,
  signal: AbortSignal,
) {
  const memory = new Map<string, PreviousValues>();
  const startup = AbortSignal.any([signal, AbortSignal.timeout(READ_DEADLINE_MS)]);
  const { start, picked } = changesDuringRead(database, signal);
  async function load() {
    await send(database, memory, startup);
    const stored = await parsedFrom("GET", PATH, LookRecord, { signal: startup });
    const seed = previousKnown(start);
    const values = sharedKeys.some((key) => seed[key] !== undefined && !Object.hasOwn(stored, key))
      ? previousKnown(
          await parsedFrom(post(DATABASE_WRITE_DEADLINE_MS), `${PATH}/initialize`, LookRecord, {
            json: seed,
            signal: startup,
          }),
        )
      : previousKnown(stored);
    const current = cachedValues(readCache());
    if (startup.aborted) return;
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
  let queue = load().catch(() => {});
  return (values: PreviousValues) => {
    const entry = pendingEntry(database, values);
    for (const key of Object.keys(values)) picked.add(key);
    try {
      localStorage.setItem(entry.name, entry.value);
    } catch {
      memory.set(entry.name, values);
    }
    queue = queue.then(() => send(database, memory, signal)).catch(() => {});
  };
}
