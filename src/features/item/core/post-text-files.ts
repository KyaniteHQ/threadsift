import { eq } from "drizzle-orm";

import { INLINE_TEXT_BYTES } from "../../../core/contract/limits.ts";
import { NO_FILES } from "../../../core/jobs/job-outcome.ts";
import type { ClaimedItemJob, JobFiles, JobPorts } from "../../../core/jobs/job-outcome.ts";
import { items } from "../../../core/schema/schema.ts";
import type { ItemRow } from "../../../core/schema/schema.ts";
import { copiesOf, capturedFiles } from "../../../core/stored-files/item-file-objects.ts";

const ENCODER = new TextEncoder();

export interface PlacedText {
  readonly columns: Readonly<Pick<ItemRow, "postText" | "postTextKey">> | null;
  readonly files: JobFiles;
}

const UNCHANGED: PlacedText = { columns: null, files: NO_FILES };

async function previousKeys({ db }: Pick<JobPorts, "db">, itemId: number) {
  const [copies, [row]] = await db.batch([
    copiesOf(db, itemId),
    db.select({ key: items.postTextKey }).from(items).where(eq(items.id, itemId)),
  ] as const);

  return row !== undefined && row.key !== null ? capturedFiles([row.key], copies) : [];
}

export async function placePostText(
  ports: Pick<JobPorts, "db" | "files">,
  job: Readonly<Pick<ClaimedItemJob, "itemId" | "attemptKey">>,
  text: string | null | undefined,
  replaced?: ReadonlyArray<string>,
): Promise<PlacedText> {
  if (text === undefined) return UNCHANGED;

  const superseded = replaced ?? (await previousKeys(ports, job.itemId));
  const bytes = text === null ? null : ENCODER.encode(text);

  if (bytes === null || bytes.length <= INLINE_TEXT_BYTES) {
    return { columns: { postText: text, postTextKey: null }, files: { written: [], superseded } };
  }

  const written = job.attemptKey;
  await ports.files.put(written, bytes);

  return {
    columns: { postText: null, postTextKey: written },
    files: { written: [written], superseded },
  };
}
