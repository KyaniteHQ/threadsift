import { local, readStorage, unstore } from "../base/storage-change.ts";
import { acrossTabs, enteredBefore, laterThan, markEntered } from "./entered-library.ts";
import type { Observation } from "./entered-library.ts";
import { databaseOfKey, isLibraryEntry } from "./library-entries.ts";

function removeEntriesWhere(removes: (key: string) => boolean): void {
  for (const key of readStorage(() => Object.keys(localStorage), null) ?? []) {
    if (removes(key)) unstore(local, key);
  }
}

function entering({ database, arrivedAt }: Readonly<Observation>): void {
  if (!markEntered(database, arrivedAt)) return;

  removeEntriesWhere((key) => {
    const owner = databaseOfKey(key);

    return owner !== undefined && owner !== database;
  });
}

export function enterDatabase(
  observed: Readonly<Observation>,
  publish: () => boolean,
): Promise<boolean> {
  return acrossTabs(() => {
    const entered = enteredBefore();

    if (!laterThan(entered, observed) || !publish()) return false;

    if (entered?.database !== observed.database) entering(observed);

    return true;
  });
}

function forget(): void {
  markEntered(null, Date.now());
  removeEntriesWhere(isLibraryEntry);
}

export function forgetLibraryEntries(signedOut: () => boolean): Promise<void> {
  return acrossTabs(() => {
    if (signedOut()) forget();
  });
}
