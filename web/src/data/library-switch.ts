import { heldDraftKeys, releaseDraft } from "../base/draft-memory.ts";
import { local, storedKeys, tab, unstore } from "../base/storage-change.ts";
import { acrossTabs, enteredBefore, laterThan, markEntered } from "./entered-library.ts";
import type { Observation } from "./entered-library.ts";
import { PREFIXES, READING_PLACES, databaseOfKey } from "./library-entries.ts";
import { dropDraftText } from "./note-drafts.ts";
import { dropSavesWhere } from "./save-memory.ts";
import { NOTE_DRAFTS, reconcileDrafts } from "./unsaved-notes.ts";

function ofAnotherLibraryThan(database: string | null) {
  return (key: string): boolean => {
    const owner = databaseOfKey(key);

    return owner !== undefined && owner !== database;
  };
}

function removeEntriesWhere(removes: (key: string) => boolean): void {
  const keys = new Set(
    [local, tab].flatMap((storageOf) => storedKeys(storageOf) ?? []).concat(heldDraftKeys()),
  );

  dropSavesWhere(removes);

  for (const key of keys) {
    if (!removes(key)) continue;

    const removed = [local, tab].map((storageOf) => unstore(storageOf, key));

    if (!removed.includes(false)) releaseDraft(key);
    else if (key.startsWith(NOTE_DRAFTS)) dropDraftText(key);
  }

  reconcileDrafts();
}

function entering({ database, arrivedAt }: Readonly<Observation>): void {
  const ofAnotherLibrary = ofAnotherLibraryThan(database);

  if (markEntered(database, arrivedAt)) removeEntriesWhere(ofAnotherLibrary);
  else forgetHeldWhere(ofAnotherLibrary);
}

function forgetHeldWhere(releases: (key: string) => boolean): void {
  dropSavesWhere(releases);

  for (const key of heldDraftKeys()) {
    if (releases(key)) dropDraftText(key);
  }

  reconcileDrafts();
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

export function forgetTabNotesOfOtherLibraries(): void {
  const entered = enteredBefore();

  if (entered === null) return;

  if (entered.database === null) unstore(tab, READING_PLACES);

  const ofAnotherLibrary = ofAnotherLibraryThan(entered.database);
  const noteOfAnotherLibrary = (key: string): boolean =>
    key.startsWith(NOTE_DRAFTS) && ofAnotherLibrary(key);

  for (const key of storedKeys(tab) ?? []) {
    if (noteOfAnotherLibrary(key) && !unstore(tab, key)) dropDraftText(key);
  }

  forgetHeldWhere(noteOfAnotherLibrary);
}
