import { enteredBefore } from "../data/entered-library.ts";
import { askLookEarly } from "../look/look-early.ts";
import { askLibraryEarly } from "../store/library-early.ts";

export function askOpeningReads(address: string): void {
  const database = enteredBefore()?.database ?? null;

  if (database === null) return;

  askLookEarly(database);
  askLibraryEarly(database, address);
}
