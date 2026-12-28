type Refusal = "getItem" | "ownKeys" | "setItem" | "removeItem";

export const refused = new Set<Refusal>();

function answer<Value>(call: Refusal, run: () => Value): Value {
  if (refused.has(call)) throw new Error("storage refuses");

  return run();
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
      getItem: (key) => answer("getItem", () => values.get(key) ?? null),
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
      ownKeys: () => answer("ownKeys", () => [...values.keys()]),
      getOwnPropertyDescriptor: (_, key) => ({
        configurable: true,
        enumerable: true,
        value: values.get(String(key)),
      }),
    },
  );
}

export function freshStorage(): Readonly<{ tab: Storage; local: Storage }> {
  const tab = browserStorage();
  const local = browserStorage();

  refused.clear();
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: tab });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: local });

  return { tab, local };
}
