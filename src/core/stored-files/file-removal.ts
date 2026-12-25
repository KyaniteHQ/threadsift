import type { Database } from "../kernel/database.ts";
import { bestEffort } from "../kernel/failure-log.ts";
import type { FileStore } from "../kernel/file-store.ts";
import { unreferenced } from "./item-file-objects.ts";

export async function deleteQuietly(
  ports: Readonly<{ db: Database; files: Pick<FileStore, "delete"> }>,
  keys: ReadonlyArray<string>,
): Promise<void> {
  if (keys.length === 0) return;

  await bestEffort({ event: "file-not-deleted", fields: { keys: keys.length } }, async () => {
    const doomed = await unreferenced(ports.db, keys);
    if (doomed.length > 0) await ports.files.delete(doomed);
  });
}
