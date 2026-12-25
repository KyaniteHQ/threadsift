import type { Entry } from "../../../src/core/contract/highlights-page-contract.ts";

export interface EntryGroup {
  readonly key: string;
  readonly item: Entry["item"];
  readonly entries: ReadonlyArray<Entry>;
}

export function entryKey({ kind, id }: Readonly<Entry>): string {
  return `${kind}:${String(id)}`;
}

export function entryGroups(entries: ReadonlyArray<Entry>): ReadonlyArray<EntryGroup> {
  const groups: Array<EntryGroup> = [];

  for (const entry of entries) {
    const last = groups.at(-1);

    if (last?.item.id === entry.item.id) {
      groups[groups.length - 1] = { ...last, entries: [...last.entries, entry] };
    } else {
      groups.push({ key: entryKey(entry), item: entry.item, entries: [entry] });
    }
  }

  return groups;
}
