import type { z } from "zod";

import { STORAGE_KEY } from "../../design/system/settings.ts";
import { knownLook, LookRecord } from "../../src/core/contract/look-contract.ts";
import type { LookValues } from "../../src/core/contract/look-contract.ts";
import { changeStorage, readStorage } from "./storage-change.ts";

type LookRecordValues = z.infer<typeof LookRecord>;

export function cachedValues(text: string | null) {
  return readStorage<LookRecordValues>(() => LookRecord.parse(JSON.parse(text ?? "{}")), {});
}

export function readCache(): string | null {
  return readStorage(() => localStorage.getItem(STORAGE_KEY), null);
}

export function cacheChoices(values: Readonly<Record<string, string>>) {
  if (Object.keys(values).length === 0) return;
  changeStorage(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...cachedValues(readCache()), ...values }));
  });
}

export function pendingLookPrefix(database: string): string {
  return `threadsift.pending-look.${database}.`;
}

export function pendingLookEntry(database: string, values: LookValues) {
  const stamp = Math.floor((performance.timeOrigin + performance.now()) * 1000);
  const nonce = crypto.getRandomValues(new Uint32Array(2)).join("-");
  return {
    name: `${pendingLookPrefix(database)}${String(stamp)}-${nonce}`,
    value: JSON.stringify(knownLook(values)),
  };
}

function choiceStamp(name: string): string {
  return name.slice(name.lastIndexOf(".") + 1);
}

export function inChoiceOrder(entries: ReadonlyArray<readonly [string, LookValues]>) {
  return entries.toSorted(([one], [other]) => choiceStamp(one).localeCompare(choiceStamp(other)));
}

export function movePendingLook(
  from: string,
  to: string,
  unstored: Readonly<Pick<Map<string, LookValues>, "set">>,
) {
  for (const { name, values } of pendingLook(from)) {
    const moved = `${pendingLookPrefix(to)}${name.slice(pendingLookPrefix(from).length)}`;
    const copied = changeStorage(() => {
      localStorage.setItem(moved, JSON.stringify(values));
    });

    if (!copied) unstored.set(moved, values);
    changeStorage(() => {
      localStorage.removeItem(name);
    });
  }
}

export function pendingLook(database: string) {
  return readStorage(
    () =>
      Object.keys(localStorage)
        .filter((name) => name.startsWith(pendingLookPrefix(database)))
        .toSorted()
        .map((name) => ({
          name,
          values: knownLook(cachedValues(localStorage.getItem(name))),
        })),
    [],
  );
}
