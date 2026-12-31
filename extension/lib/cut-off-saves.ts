import { browser } from "wxt/browser";
import { z } from "zod";

import { logFailure } from "./log.ts";

const PREFIX = "saving:";

const AddressSchema = z.string();

const running = new Set<string>();

async function noted(change: () => Promise<void>): Promise<void> {
  try {
    await change();
  } catch (cause) {
    logFailure("save-note-failed", cause);
  }
}

export function forgetSaves(keys: Array<string>): Promise<void> {
  return noted(() => browser.storage.local.remove(keys));
}

export async function whileNoted<Result>(
  address: string,
  save: () => Promise<Result>,
): Promise<Result> {
  const key = `${PREFIX}${crypto.randomUUID()}`;

  running.add(key);
  await noted(() => browser.storage.local.set({ [key]: address }));

  try {
    return await save();
  } finally {
    await forgetSaves([key]);
    running.delete(key);
  }
}

export async function cutOffSaves(): Promise<ReadonlyMap<string, string>> {
  const found = new Map<string, string>();

  await noted(async () => {
    for (const [key, value] of Object.entries(await browser.storage.local.get(null))) {
      const address = AddressSchema.safeParse(value);

      if (key.startsWith(PREFIX) && !running.has(key) && address.success) {
        found.set(key, address.data);
      }
    }
  });

  return found;
}

export async function forgetSavesOf(address: string): Promise<void> {
  const same = [...(await cutOffSaves())].filter(([, found]) => found === address);

  await forgetSaves(same.map(([key]) => key));
}
