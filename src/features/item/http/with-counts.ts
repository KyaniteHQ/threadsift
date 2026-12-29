export function withCounts<Shown extends object, Counts>(
  shown: Shown,
  counts: Counts | null,
): Shown | (Shown & { readonly counts: Counts }) {
  return counts === null ? shown : { ...shown, counts };
}
