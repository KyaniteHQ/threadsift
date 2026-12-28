import type { z } from "zod";

import { STORAGE_KEY } from "../../../design/system/settings.ts";
import { knownLook, LookRecord, sharedKeys } from "../../../src/core/contract/look-contract.ts";
import type { LookValues, SharedKey } from "../../../src/core/contract/look-contract.ts";
import {
  changeStorage,
  local,
  readStorage,
  storedText,
  storeForBrowser,
} from "../base/storage-change.ts";

type LookRecordValues = z.infer<typeof LookRecord>;

const CHOICE_PREFIX = "threadsift.look-pending.";
const PREVIOUS_PREFIX = "threadsift.pending-look.";

export interface LookChoice {
  readonly key: SharedKey;
  readonly operation: string;
  readonly values: LookValues;
}

function cachedValues(text: string | null | undefined): LookRecordValues {
  return readStorage(() => LookRecord.parse(JSON.parse(text ?? "{}")), null) ?? {};
}

export function knownCache(text: string | null | undefined): LookValues {
  return knownLook(cachedValues(text));
}

export function readCache(): string | null | undefined {
  return storedText(local, STORAGE_KEY);
}

export function followLook(changed: (event: StorageEvent) => void, signal: AbortSignal): void {
  window.addEventListener("storage", changed, { signal });
}

export function cacheChoices(values: Readonly<Record<string, string>>): boolean {
  if (Object.keys(values).length === 0) return true;
  const cached = readCache();
  if (cached === undefined) return false;
  return storeForBrowser(
    local,
    STORAGE_KEY,
    JSON.stringify({ ...cachedValues(cached), ...values }),
  );
}

function timeOf(operation: string): number {
  return Number(operation.slice(0, operation.indexOf("-")));
}

function randomOf(operation: string): string {
  return operation.slice(operation.indexOf("-") + 1);
}

export function choiceOrder(one: LookChoice, other: LookChoice): number {
  const elapsed = timeOf(one.operation) - timeOf(other.operation);
  if (elapsed !== 0) return elapsed;
  const [random, otherRandom] = [randomOf(one.operation), randomOf(other.operation)];
  if (random === otherRandom) return 0;
  return random < otherRandom ? -1 : 1;
}

function nameOf({ key, operation }: LookChoice): string {
  return `${CHOICE_PREFIX}${key}.${operation}`;
}

export function choiceAfter(
  earlier: ReadonlyArray<LookChoice>,
  key: SharedKey,
  values: LookValues,
): LookChoice {
  const now = Math.floor((performance.timeOrigin + performance.now()) * 1000);
  const time = Math.max(now, ...earlier.map(({ operation }) => timeOf(operation) + 1));
  const [random = 0] = crypto.getRandomValues(new Uint32Array(1));
  return { key, operation: `${String(time)}-${String(random)}`, values };
}

export function choiceNamed(name: string | null, value: string | null): LookChoice | null {
  if (name === null || !name.startsWith(CHOICE_PREFIX)) return null;
  const [setting, operation = ""] = name.slice(CHOICE_PREFIX.length).split(".");
  const key = sharedKeys.find((candidate) => candidate === setting);
  return key === undefined ? null : { key, operation, values: knownLook({ [key]: value }) };
}

export function storedChoices(key: SharedKey): ReadonlyArray<LookChoice> {
  return Object.keys(localStorage)
    .flatMap((name) => {
      if (!name.startsWith(`${CHOICE_PREFIX}${key}.`)) return [];
      const choice = choiceNamed(name, localStorage.getItem(name));
      return choice?.values[key] === undefined ? [] : [choice];
    })
    .toSorted(choiceOrder);
}

export function choiceEntry(choice: LookChoice) {
  return { name: nameOf(choice), value: String(choice.values[choice.key]) };
}

export function storeChoice(choice: LookChoice): boolean {
  const { name, value } = choiceEntry(choice);
  return storeForBrowser(local, name, value);
}

export function removeChoice(choice: LookChoice): boolean {
  return changeStorage(() => {
    localStorage.removeItem(nameOf(choice));
  });
}

export function removePreviousChoices(): void {
  changeStorage(() => {
    for (const name of Object.keys(localStorage)) {
      if (name.startsWith(PREVIOUS_PREFIX)) localStorage.removeItem(name);
    }
  });
}
