import { RESTORE_FINGERPRINTS, readEntry, writeEntry } from "../data/database-storage.ts";

type Chosen = Readonly<Pick<File, "name" | "size" | "lastModified">>;

export type FingerprintMatch = "match" | "other" | "unknown";

const inPage = new Map<string, string>();

function fingerprintOf({ name, size, lastModified }: Chosen): string {
  return `${name}|${String(size)}|${String(lastModified)}`;
}

function storedFingerprint(database: string, id: number): string | null {
  return (
    readEntry(RESTORE_FINGERPRINTS, database, id) ?? inPage.get(`${database}.${String(id)}`) ?? null
  );
}

export function rememberFingerprint(database: string, id: number, file: Chosen): void {
  const fingerprint = fingerprintOf(file);

  inPage.set(`${database}.${String(id)}`, fingerprint);
  writeEntry(RESTORE_FINGERPRINTS, database, id, fingerprint);
}

export function knowsFingerprint(database: string, id: number): boolean {
  return storedFingerprint(database, id) !== null;
}

export function matchFingerprint(database: string, id: number, file: Chosen): FingerprintMatch {
  const stored = storedFingerprint(database, id);

  if (stored === null) return "unknown";

  return stored === fingerprintOf(file) ? "match" : "other";
}
