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
