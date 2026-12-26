import type { ItemSort } from "../../../src/core/contract/item-contract.ts";
import { enteredBefore } from "../data/entered-library.ts";
import { askLookEarly } from "../look/look-early.ts";
import { askLibraryEarly } from "../store/library-early.ts";

export function askOpeningReads(address: string, sort: ItemSort): void {
  const database = enteredBefore()?.database ?? null;

  if (database === null) return;

  askLookEarly(database);
  askLibraryEarly(database, address, sort);
}
