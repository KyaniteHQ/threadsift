type Distinct<Unread, Value> = Unread & ([Unread] extends [Readonly<Value>] ? never : unknown);

export function readStorage<Value, const Unread>(
  read: () => Value,
  unread: Distinct<Unread, Value>,
): Value | Unread {
  try {
    return read();
  } catch {
    return unread;
  }
}

export function storedText(storageOf: StorageOf, key: string): string | null | undefined {
  return readStorage(() => ({ text: storageOf().getItem(key) }), null)?.text;
}

export function changeStorage(change: () => void): boolean {
  try {
    change();

    return true;
  } catch {
    return false;
  }
}

export function localKeys(): ReadonlyArray<string> {
  return readStorage(() => Object.keys(localStorage), null) ?? [];
}

type StorageOf = () => Storage;

export const local: StorageOf = () => localStorage;

export const tab: StorageOf = () => sessionStorage;

export function storeForBrowser(storageOf: StorageOf, key: string, text: string): boolean {
  return changeStorage(() => {
    storageOf().setItem(key, text);
  });
}

export function unstore(storageOf: StorageOf, key: string): void {
  changeStorage(() => {
    storageOf().removeItem(key);
  });
}
