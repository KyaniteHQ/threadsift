export function changeStorage(change: () => void): boolean {
  try {
    change();

    return true;
  } catch {
    return false;
  }
}
