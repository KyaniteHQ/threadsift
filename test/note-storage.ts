import { afterEach, beforeEach } from "node:test";

import { enterDatabase, forgetDrafts } from "../web/src/database-storage.ts";

type Refusal = "setItem" | "removeItem";

export const refused = new Set<Refusal>();

function answer(call: Refusal, change: () => void): void {
  if (refused.has(call)) throw new Error("storage refuses");

  change();
}

function browserStorage(): Storage {
  const values = new Map<string, string>();

  return new Proxy<Storage>(
    {
      get length() {
        return values.size;
      },
      clear: () => {
        values.clear();
      },
      key: (at) => [...values.keys()][at] ?? null,
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => {
        answer("setItem", () => {
          values.set(key, value);
        });
      },
      removeItem: (key) => {
        answer("removeItem", () => {
          values.delete(key);
        });
      },
    },
    {
      ownKeys: () => [...values.keys()],
      getOwnPropertyDescriptor: (_, key) => ({
        configurable: true,
        enumerable: true,
        value: values.get(String(key)),
      }),
    },
  );
}

export const LIBRARY = "one";

export const ITEM = 7;

export const enter = (database: string) =>
  enterDatabase({ database, startedAt: Date.now() + 1, arrivedAt: Date.now() }, () => true);

export function noteLibraryAsAnotherTab(database: string | null): void {
  localStorage.setItem("threadsift.database", JSON.stringify({ database, askedAt: Date.now() }));
}

const STORES = ["sessionStorage", "localStorage"] as const;

export function withFreshStorage(): void {
  const before = STORES.map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );

  beforeEach(async () => {
    refused.clear();
    for (const name of STORES) {
      Object.defineProperty(globalThis, name, { configurable: true, value: browserStorage() });
    }
    await enter("other");
    await enter(LIBRARY);
    forgetDrafts(LIBRARY, ITEM);
  });

  afterEach(() => {
    for (const [name, descriptor] of before) {
      if (descriptor === undefined) Reflect.deleteProperty(globalThis, name);
      else Object.defineProperty(globalThis, name, descriptor);
    }
  });
}
