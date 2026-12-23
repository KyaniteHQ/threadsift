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

export function freshStorage(): Readonly<{ tab: Storage; local: Storage }> {
  const tab = browserStorage();
  const local = browserStorage();

  refused.clear();
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: tab });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: local });

  return { tab, local };
}
