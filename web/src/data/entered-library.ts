import { z } from "zod";

import { changeStorage, local, readStorage, storeForBrowser } from "../base/storage-change.ts";
import type { StorageOf } from "../base/storage-change.ts";

const ENTERED = "threadsift.database";

const CLOCK_SLACK_MS = 1000;

const EnteredSchema = z
  .object({ database: z.string().min(1).nullable(), askedAt: z.number() })
  .transform(({ database, askedAt }) => ({
    database,
    enteredAt: askedAt > Date.now() + CLOCK_SLACK_MS ? 0 : askedAt,
  }));

type Entered = z.output<typeof EnteredSchema>;

export interface Observation {
  readonly database: string;
  readonly startedAt: number;
  readonly arrivedAt: number;
}

export function followLibrary(changed: () => void, signal: AbortSignal): void {
  addEventListener("storage", changed, { signal });
}

export function enteredBefore(): Entered | null {
  return readStorage(
    () => EnteredSchema.parse(JSON.parse(localStorage.getItem(ENTERED) ?? "null")),
    null,
  );
}

export function laterThan(
  entered: Readonly<Entered> | null,
  observed: Readonly<Observation>,
): boolean {
  return (
    entered === null ||
    entered.database === observed.database ||
    observed.startedAt > entered.enteredAt
  );
}

export async function acrossTabs<Result>(step: () => Result): Promise<Result> {
  if (!("locks" in navigator)) return step();

  try {
    return await navigator.locks.request(ENTERED, step);
  } catch {
    return step();
  }
}

export function markEntered(database: string | null, enteredAt: number): boolean {
  return storeForBrowser(local, ENTERED, JSON.stringify({ database, askedAt: enteredAt }));
}

export function whenLater(
  observed: Readonly<Observation>,
  publish: () => boolean,
): Promise<boolean> {
  return acrossTabs(() => laterThan(enteredBefore(), observed) && publish());
}

export function libraryEnteredSince(startedAt: number): boolean {
  const entered = enteredBefore();

  return entered !== null && entered.database !== null && startedAt <= entered.enteredAt;
}

export function signedOutInAnotherTab(): boolean {
  return enteredBefore()?.database === null;
}

export function isEntered(database: string): boolean {
  return enteredBefore()?.database === database;
}

export function isLeft(database: string): boolean {
  const entered = enteredBefore();

  return entered !== null && entered.database !== database;
}

export function storeInLibrary(
  storageOf: StorageOf,
  database: string,
  key: string,
  text: string,
): boolean {
  return (
    isEntered(database) &&
    changeStorage(() => {
      storageOf().setItem(key, text);
    })
  );
}
