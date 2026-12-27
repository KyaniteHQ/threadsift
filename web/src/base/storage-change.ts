export function readStorage<Value>(read: () => Value, fallback: Value): Value {
  try {
    return read();
  } catch {
    return fallback;
  }
}

export function changeStorage(change: () => void): boolean {
  try {
    change();

    return true;
  } catch {
    return false;
  }
}

export type StorageOf = () => Storage;

export const local: StorageOf = () => localStorage;

export const tab: StorageOf = () => sessionStorage;

export function storeForBrowser(storageOf: StorageOf, key: string, text: string): boolean {
  return changeStorage(() => {
    storageOf().setItem(key, text);
  });
}

export function unstore(storageOf: StorageOf, key: string): boolean {
  return changeStorage(() => {
    storageOf().removeItem(key);
  });
}

export function storedKeys(storageOf: StorageOf): ReadonlyArray<string> {
  return readStorage(() => Object.keys(storageOf()), []);
}
