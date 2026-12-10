export function batchesOf<Item>(items: ReadonlyArray<Item>, size: number): Array<Array<Item>> {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );
}
