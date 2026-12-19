import { exportedZip } from "./export-restore-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";
import { entriesOf, rootOf, withoutEntry, zipOf } from "./zip-fixtures.ts";

export async function restoredWithout(source: Instance, fileKey: string): Promise<Instance> {
  const entries = await entriesOf(await exportedZip(source));
  const target = await Instance.start({ secretKey: SECRET_KEY });

  await target.setUp();
  await startedRestore(target, zipOf(withoutEntry(entries, `${rootOf(entries)}${fileKey}`)));
  await restoredDone(target);

  return target;
}
