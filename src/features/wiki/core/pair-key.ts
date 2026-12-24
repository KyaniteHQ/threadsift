export function pairKey(first: number, second: number): string {
  return first < second
    ? `${String(first)}:${String(second)}`
    : `${String(second)}:${String(first)}`;
}
