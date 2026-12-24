import { enterDatabase } from "../web/src/database-storage.ts";
import { matchFingerprint } from "../web/src/restore-fingerprint.ts";
import type { FingerprintMatch } from "../web/src/restore-fingerprint.ts";

export function matchAfterReload(
  database: string,
  id: number,
  file: Readonly<File>,
): FingerprintMatch {
  enterDatabase({ database, startedAt: Date.now() + 2, arrivedAt: Date.now() }, () => true);

  return matchFingerprint(database, id, file);
}
