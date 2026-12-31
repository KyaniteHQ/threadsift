import type { Tidying } from "../../../src/core/contract/tidying-contract.ts";
import { plural } from "../base/plural.ts";

export const NOT_CONFIRMED = "Couldn’t confirm whether the change was undone.";

const UNDONE = "Undone.";
const ONE_KEPT = "1 item had changed since and stays as it is.";
const MANY_KEPT = "{count} items had changed since and stay as they are.";

function countOf(count: number, one: string, many: string): ReadonlyArray<string> {
  return count === 0 ? [] : [plural(count, one, many)];
}

export function tidiedText(tidying: Tidying): Readonly<{ what: string; how: string | null }> {
  const { caller, items, topicsJoined, groupsMoved, tagsJoined, tagsDropped } = tidying;

  if (caller !== null) {
    return { what: `${caller} changed ${plural(items, "1 item", "{count} items")}`, how: null };
  }

  const steps = [
    ...countOf(topicsJoined, "1 topic renamed or joined", "{count} topics renamed or joined"),
    ...countOf(groupsMoved, "1 group moved", "{count} groups moved"),
    ...countOf(tagsJoined, "1 tag renamed or joined", "{count} tags renamed or joined"),
    ...countOf(tagsDropped, "1 tag dropped", "{count} tags dropped"),
  ];

  return { what: plural(items, "Tidied 1 item", "Tidied {count} items"), how: steps.join(", ") };
}

export function undoneText(kept: number): string {
  return [UNDONE, ...countOf(kept, ONE_KEPT, MANY_KEPT)].join(" ");
}
