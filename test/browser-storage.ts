let refusesReads = false;

export function whileRefusingReads(run: () => void): void {
  refusesReads = true;

  try {
    run();
  } finally {
    refusesReads = false;
  }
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
      getItem: (key) => {
        if (refusesReads) throw new Error("storage refuses");

        return values.get(key) ?? null;
      },
      setItem: (key, value) => {
        values.set(key, value);
      },
      removeItem: (key) => {
        values.delete(key);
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

  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: tab });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: local });

  return { tab, local };
}
