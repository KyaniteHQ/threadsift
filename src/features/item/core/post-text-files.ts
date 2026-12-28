import { INLINE_TEXT_BYTES } from "../../../core/contract/limits.ts";
import type { ClaimedItemJob, JobFiles, JobPorts } from "../../../core/jobs/job-outcome.ts";
import type { ItemRow } from "../../../core/schema/schema.ts";

const ENCODER = new TextEncoder();

export interface PlacedText {
  readonly columns: Readonly<Pick<ItemRow, "postText" | "postTextKey">> | null;
  readonly files: JobFiles;
}

export async function placePostText(
  ports: Pick<JobPorts, "files">,
  job: Readonly<Pick<ClaimedItemJob, "attemptKey">>,
  text: string | null,
  superseded: ReadonlyArray<string>,
): Promise<PlacedText> {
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
