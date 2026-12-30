import { and, eq, not, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { IMAGE_STEM, itemFileKey, imageKey } from "../../../core/contract/file-keys.ts";
import { IMAGE_EXTENSIONS } from "../../../core/contract/image-type.ts";
import { HOUR_MS } from "../../../core/contract/time-units.ts";
import { digestOn, linkedTagNames } from "../../../core/digest-state/digest-stored.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { hasOpenJob } from "../../../core/jobs/job-rows.ts";
import { claimingRun } from "../../../core/jobs/scheduled-run.ts";
import type { PictureRun } from "../../../core/kernel/ai-runtime.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import {
  libraryName,
  libraryRead,
  showsLibrary,
} from "../../../core/library-hold/library-identity.ts";
import { heldBatch, holdsNoRestore, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import { digests, items, media } from "../../../core/schema/schema.ts";
import { MADE_PICTURE } from "./media-removal.ts";
import { pictureRequest } from "./picture-request.ts";

const PICTURE_TASK = "picture";
const PICTURE_TYPE = "image/webp";

const SETTLED = not(hasOpenJob());

function digestWithoutPicture(db: Database, which: SQL | undefined) {
  const pictured = sql`exists (select 1 from ${media} where ${and(
    eq(media.itemId, items.id),
    or(
      and(eq(media.role, "photo"), eq(media.outcome, "stored")),
      eq(media.sourceUrl, MADE_PICTURE.sourceUrl),
    ),
  )})`;

  return db
    .select({
      itemId: items.id,
      digestId: digests.id,
      title: digests.title,
      tags: linkedTagNames(items.id),
    })
    .from(items)
    .innerJoin(digests, digestOn("current"))
    .where(and(not(pictured), which));
}

type Owed = Readonly<Awaited<ReturnType<typeof digestWithoutPicture>>[number]>;

async function rowOf(
  { files }: Pick<JobPorts, "files">,
  { itemId, digestId }: Owed,
  run: Exclude<PictureRun, { kind: "not-run" }>,
) {
  const row = { itemId, role: "photo", ...MADE_PICTURE, alt: "" } as const;

  if (run.kind === "no-picture") return { ...row, outcome: "failed" } as const;

  const stem = itemFileKey(itemId, `${IMAGE_STEM}${String(digestId)}-0-`);
  const fileKey = imageKey(stem, MADE_PICTURE.position, IMAGE_EXTENSIONS[PICTURE_TYPE]);

  await files.put(fileKey, run.webp);

  return {
    ...row,
    outcome: "stored",
    fileKey,
    contentType: PICTURE_TYPE,
    size: run.webp.length,
  } as const;
}

export async function makeOwedPicture(
  ports: Readonly<Pick<JobPorts, "db" | "files" | "ai">>,
  now: number,
): Promise<void> {
  const { db, ai } = ports;

  if (ai.pictures === null) return;

  const claimed = await claimingRun(
    db,
    PICTURE_TASK,
    now,
    HOUR_MS,
    sql`${holdsNoRestore(db)} and exists ${digestWithoutPicture(db, SETTLED)}`,
  );

  if (claimed.length === 0) return;

  const identity = await libraryRead(db);
  const [owed] = await digestWithoutPicture(db, SETTLED)
    .orderBy(sql`random()`)
    .limit(1);

  if (owed === undefined) return;

  const run = await ai.pictures(pictureRequest(owed.title, owed.tags));

  if (run.kind !== "made") report("picture-not-made", { itemId: owed.itemId, reason: run.kind });

  if (run.kind === "not-run") return;

  const row = await rowOf(ports, owed, run);
  const stillOwed = and(eq(items.id, owed.itemId), eq(digests.id, owed.digestId));

  await whileOpen(() =>
    heldBatch(
      db,
      [db.insert(media).values(row)],
      sql`${showsLibrary(libraryName(identity))} and exists ${digestWithoutPicture(db, stillOwed)}`,
    ),
  );
}
