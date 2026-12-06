import { itemFilesPrefix } from "../../../core/contract/file-keys.ts";
import { removedRetiredObjects } from "../../../core/kernel/export-retire.ts";
import { logFailure } from "../../../core/kernel/failure-log.ts";
import { listedKeys } from "../../../core/kernel/file-pages.ts";
import type { Ports } from "../../../core/kernel/ports.ts";

export type FilePorts = Pick<Ports, "db" | "files">;

export async function deletedFilesQuietly(
  ports: Readonly<FilePorts>,
  itemId: number,
): Promise<void> {
  try {
    const keys = await listedKeys(ports.files, itemFilesPrefix(itemId));

    if (keys.length > 0) await ports.files.delete(keys);

    await removedRetiredObjects(ports);
  } catch (error) {
    logFailure("item-files-not-deleted", { itemId }, error);
  }
}
