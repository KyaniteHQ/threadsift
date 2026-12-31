import { STORAGE_KEY } from "../../../design/system/settings.ts";
import { within } from "../../../src/core/contract/deadline.ts";
import { knownLook, sharedKeys } from "../../../src/core/contract/look-contract.ts";
import type { LookValues, SharedKey } from "../../../src/core/contract/look-contract.ts";
import { READ_DEADLINE_MS } from "../base/calls.ts";
import { whenSeenAgain } from "../base/seen-again.ts";
import { serialQueue } from "../base/serial-queue.ts";
import { readStorage } from "../base/storage-change.ts";
import { DATABASE_WRITE_DEADLINE } from "../base/write-deadlines.ts";
import { initializeLook, readLook, saveLook } from "./look-api.ts";
import { dropChangedLook } from "./look-early.ts";
import {
  cacheChoices,
  choiceAfter,
  choiceNamed,
  choiceOrder,
  followLook,
  knownCache,
  readCache,
  removeChoice,
  storeChoice,
  storedChoices,
} from "./look-storage.ts";
import type { LookChoice } from "./look-storage.ts";

const LOCK = "threadsift.look";

export interface LookQueue {
  readonly started: Promise<void>;
  readonly pick: (values: LookValues) => void;
  readonly choices: () => LookValues;
  readonly unsaved: () => ReadonlyArray<SharedKey>;
}

async function accepts(choice: LookChoice, signal: AbortSignal): Promise<boolean> {
  try {
    await saveLook(choice.values, signal);
    return true;
  } catch {
    return false;
  }
}

async function initialized(values: LookValues, signal: AbortSignal): Promise<LookValues> {
  try {
    return knownLook(await initializeLook(values, signal));
  } catch {
    return {};
  }
}

function waitingChoices(key: SharedKey): ReadonlyArray<LookChoice> | null {
  return readStorage(() => storedChoices(key), null);
}

function removeBefore(choice: LookChoice): boolean {
  const older = waitingChoices(choice.key)?.filter((entry) => choiceOrder(entry, choice) < 0);
  return older?.every((entry) => removeChoice(entry)) ?? false;
}

function removeThrough(choice: LookChoice): void {
  if (removeBefore(choice)) removeChoice(choice);
}

function acceptedIntoCache(choice: LookChoice): boolean {
  const isNewest = waitingChoices(choice.key)?.every((entry) => choiceOrder(entry, choice) <= 0);
  const cached = isNewest === true && cacheChoices(choice.values);
  removeThrough(choice);
  return cached;
}

function trackRefused(changed: () => void, signal: AbortSignal) {
  const refused = new Map<SharedKey, LookChoice>();
  const unsaved = new Map<SharedKey, LookChoice>();
  const holds = (choice: LookChoice): boolean => refused.get(choice.key) === choice;

  function forget(key: SharedKey): void {
    refused.delete(key);
    unsaved.delete(key);
  }

  function latest(key: SharedKey): LookChoice | undefined | null {
    const waiting = waitingChoices(key);
    const mine = refused.get(key);
    if (waiting === null) return mine ?? null;
    const last = waiting.at(-1);
    return last !== undefined && (mine === undefined || choiceOrder(last, mine) > 0) ? last : mine;
  }

  function fail(choice: LookChoice): void {
    const last = latest(choice.key);
    if (signal.aborted || last === undefined) return;
    if (last !== null && choiceOrder(last, choice) !== 0) return;
    unsaved.set(choice.key, choice);
    changed();
  }

  function settle(choice: LookChoice): void {
    const failed = unsaved.get(choice.key);
    if (failed === undefined || choiceOrder(failed, choice) > 0) return;
    unsaved.delete(choice.key);
    changed();
  }

  return {
    holds,
    forget,
    latest,
    fail,
    settle,
    keep: (choice: LookChoice) => refused.set(choice.key, choice),
    kept: (key: SharedKey) => refused.get(key),
    choices: () =>
      knownLook(Object.fromEntries(sharedKeys.map((key) => [key, latest(key)?.values[key]]))),
    unsaved: () => [...unsaved.keys()],
  };
}

type Refused = Readonly<ReturnType<typeof trackRefused>>;

function followOtherTabs(refused: Refused, changed: () => void, signal: AbortSignal): void {
  followLook(({ key: name, oldValue, newValue }) => {
    const choice = choiceNamed(name, newValue ?? oldValue);
    if (choice === null) return;
    const mine = refused.kept(choice.key);
    if (newValue === null || mine === undefined) refused.settle(choice);
    else if (choiceOrder(mine, choice) <= 0) {
      refused.forget(choice.key);
      changed();
    }
  }, signal);
}

function guardRead(signal: AbortSignal) {
  const start = knownCache(readCache());
  const changed = new Set<SharedKey>();

  followLook(({ key: name, oldValue, newValue }) => {
    const choice = choiceNamed(name, newValue);
    if (choice !== null) changed.add(choice.key);
    if (name !== STORAGE_KEY) return;
    const before = knownCache(oldValue);
    const after = knownCache(newValue);
    for (const key of sharedKeys) {
      if (after[key] !== undefined && after[key] !== before[key]) changed.add(key);
    }
  }, signal);

  return {
    start,
    change: (key: SharedKey) => changed.add(key),
    unchanged: () => {
      const current = knownCache(readCache());
      return sharedKeys.filter((key) => !changed.has(key) && current[key] === start[key]);
    },
  };
}

type Guard = Readonly<ReturnType<typeof guardRead>>;

async function sendWaiting(
  refused: Refused,
  signal: AbortSignal,
  picked: LookChoice | null,
): Promise<void> {
  await Promise.all(
    sharedKeys.map(async (key) => {
      const choice = refused.latest(key);
      if (choice === undefined) return;
      if (choice === null) {
        if (picked?.key === key) refused.fail(picked);
      } else if (refused.holds(choice)) removeThrough(choice);
      else if (!removeBefore(choice)) refused.fail(choice);
      else if (await accepts(choice, signal)) {
        acceptedIntoCache(choice);
        refused.settle(choice);
      }
    }),
  );
}

async function sendOnce(choice: LookChoice, refused: Refused, signal: AbortSignal): Promise<void> {
  if (!refused.holds(choice)) return;
  if (!(await accepts(choice, signal))) refused.fail(choice);
  else if (acceptedIntoCache(choice) && refused.holds(choice)) refused.forget(choice.key);
}

async function storedLook(
  { start, unchanged }: Guard,
  refused: Refused,
  signal: AbortSignal,
): Promise<LookValues> {
  const stored = await readLook(signal);
  const missing = sharedKeys.filter(
    (key) =>
      start[key] !== undefined && stored[key] === undefined && refused.latest(key) === undefined,
  );
  const filled = await Promise.all(
    missing.map(async (key) => {
      const answer = await initialized(knownLook({ [key]: start[key] }), signal);
      return [key, answer[key]] as const;
    }),
  );
  signal.throwIfAborted();
  const found = { ...stored, ...Object.fromEntries(filled) };
  const open = unchanged().filter((key) => !refused.latest(key));
  return knownLook(Object.fromEntries(open.map((key) => [key, found[key]])));
}

function oneAtATime() {
  const queue = serialQueue();
  return async (limit: AbortSignal, work: () => Promise<void>): Promise<void> => {
    if ("locks" in navigator) {
      await navigator.locks.request(LOCK, { signal: limit }, work);
      return;
    }
    await queue(work);
  };
}

function chosen(
  key: SharedKey,
  values: LookValues,
  refused: Refused,
): Readonly<{ choice: LookChoice; place: "waits" | "refused" | "blocked" }> {
  const earlier = waitingChoices(key);
  const mine = refused.kept(key);
  const choice = choiceAfter([...(earlier ?? []), ...(mine ? [mine] : [])], key, values);
  if (earlier === null) return { choice, place: "blocked" };
  const stored = storeChoice(choice);
  const alone = earlier.every((entry) => removeChoice(entry));
  if (stored) return { choice, place: "waits" };
  return { choice, place: alone ? "refused" : "blocked" };
}

export function openLookQueue({
  adopt,
  changed,
  signal,
}: Readonly<{
  adopt: (values: LookValues) => void;
  changed: () => void;
  signal: AbortSignal;
}>): LookQueue {
  dropChangedLook();
  const refused = trackRefused(changed, signal);
  followOtherTabs(refused, changed, signal);
  const inTurn = oneAtATime();
  let guard: Guard | null = null;

  async function readStored(): Promise<void> {
    const limit = within(signal, AbortSignal.timeout(READ_DEADLINE_MS));
    const ended = new AbortController();
    const mine = guardRead(AbortSignal.any([signal, ended.signal]));

    guard = mine;
    try {
      await inTurn(limit, async () => {
        await sendWaiting(refused, limit, null);
        const values = await storedLook(mine, refused, limit);

        if (!limit.aborted) adopt(values);
      });
    } finally {
      ended.abort();
      guard = null;
    }
  }

  const started = readStored().catch(() => {});
  const stopSeeing = whenSeenAgain(() => {
    if (guard === null) readStored().catch(() => {});
  });

  signal.addEventListener("abort", stopSeeing, { once: true });

  function choose(key: SharedKey, values: LookValues): void {
    const { choice, place } = chosen(key, values, refused);
    const limit = within(signal, DATABASE_WRITE_DEADLINE.start());
    guard?.change(key);
    const fail = (): void => {
      refused.fail(choice);
    };
    refused.forget(key);
    if (place === "waits") {
      inTurn(limit, () => sendWaiting(refused, signal, choice)).catch(fail);
      return;
    }
    refused.keep(choice);
    if (place === "blocked") fail();
    else inTurn(limit, () => sendOnce(choice, refused, signal)).catch(fail);
  }

  return {
    started,
    pick: (values) => {
      for (const key of sharedKeys) {
        if (values[key] !== undefined) choose(key, knownLook({ [key]: values[key] }));
      }
      changed();
    },
    choices: refused.choices,
    unsaved: refused.unsaved,
  };
}
