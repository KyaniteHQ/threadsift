import { z } from "zod";

import { local, readStorage, storeForBrowser } from "../base/storage-change.ts";

const ENTERED = "threadsift.database";

const CLOCK_SLACK_MS = 1000;

const EnteredSchema = z.object({
  database: z.string().min(1).nullable(),
  enteredAt: z.number().transform((at) => (at > Date.now() + CLOCK_SLACK_MS ? 0 : at)),
});

type Entered = z.output<typeof EnteredSchema>;

export interface Observation {
  readonly database: string;
  readonly startedAt: number;
  readonly arrivedAt: number;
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

export async function acrossTabs<Result>(
  step: () => Result,
  lock = ENTERED,
): Promise<Awaited<Result>> {
  if (!("locks" in navigator)) return await step();

  try {
    return await navigator.locks.request(lock, step);
  } catch {
    return await step();
  }
}

export function markEntered(database: string | null, enteredAt: number): boolean {
  return storeForBrowser(local, ENTERED, JSON.stringify({ database, enteredAt }));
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
