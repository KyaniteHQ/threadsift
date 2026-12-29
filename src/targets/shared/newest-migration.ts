export function newestMigrationOf(names: ReadonlyArray<string>): string {
  const newest = names.toSorted().at(-1);

  if (newest === undefined) throw new Error("This build holds no migration");

  return newest;
}
