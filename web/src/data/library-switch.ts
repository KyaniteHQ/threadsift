import { local, readStorage, tab, unstore } from "../base/storage-change.ts";
import {
  acrossTabs,
  enteredBefore,
  laterThan,
  markEntered,
  signedOutInAnotherTab,
} from "./entered-library.ts";
import type { Observation } from "./entered-library.ts";
import { PREFIXES, READING_PLACES, databaseOfKey } from "./library-entries.ts";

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
  removeEntriesWhere((key) => PREFIXES.some((prefix) => key.startsWith(prefix)));
  unstore(tab, READING_PLACES);
}

export function forgetLibraryEntries(signedOut: () => boolean): Promise<void> {
  return acrossTabs(() => {
    if (signedOut()) forget();
  });
}

export function forgetPlacesOnceSignedOut(): void {
  if (signedOutInAnotherTab()) unstore(tab, READING_PLACES);
}
