import { and, desc, eq, gte, not, or, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import {
  IMAGE_STEM,
  ITEM_FILES_ROOT,
  itemFileKey,
  imageKey,
} from "../../../core/contract/file-keys.ts";
import { IMAGE_EXTENSIONS } from "../../../core/contract/image-type.ts";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../../../core/contract/time-units.ts";
import { digestOn, linkedTagNames } from "../../../core/digest-state/digest-stored.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { hasOpenJob } from "../../../core/jobs/job-rows.ts";
import { claimingRun, endedRuns } from "../../../core/jobs/scheduled-run.ts";
import type { PictureRun } from "../../../core/kernel/ai-runtime.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { holdsNoRow } from "../../../core/kernel/guards.ts";
import { DATABASE_NOW, longAgo } from "../../../core/kernel/sql-expressions.ts";
import {
  libraryName,
  libraryRead,
  showsLibrary,
} from "../../../core/library-hold/library-identity.ts";
import { heldBatch, holdsNoRestore, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import { digests, items, media, scheduledRuns } from "../../../core/schema/schema.ts";
import { MADE, MADE_PICTURE } from "./media-removal.ts";
import { pictureRequest } from "./picture-request.ts";

const TRY = "picture:";
const PAUSE = "picture-pause";
const TRIES_A_DAY = 20;
const { task, lastRunAt } = scheduledRuns;
const TRIED = sql`${task} glob ${TRY + "*"}`;
const EMPTY_ANSWERS = 3;
const PICTURE_TYPE = "image/webp";

const STORE_WITHIN_MS = 30 * MINUTE_MS;
const PICTURE_KEYS = `${ITEM_FILES_ROOT}*/${IMAGE_STEM}*-${String(MADE_PICTURE.position)}.${IMAGE_EXTENSIONS[PICTURE_TYPE]}`;

const SETTLED = not(hasOpenJob());

export function madeWhilePaused(key: Readonly<SQLWrapper>, now: number): SQL {
  return sql`(${key} glob ${PICTURE_KEYS} and exists (select 1 from ${scheduledRuns} where ${eq(task, PAUSE)} and not ${longAgo(lastRunAt, HOUR_MS, now)}))`;
}

function mayDraw(db: Database): SQL {
  return sql`${holdsNoRestore(db)}
    and (select count(*) from ${scheduledRuns} where ${TRIED}) < ${TRIES_A_DAY}`;
}

function digestWithoutPicture(db: Database, which: SQL | undefined) {
  const pictured = sql`exists (select 1 from ${media} where ${and(
    eq(media.itemId, items.id),
    or(
      and(eq(media.role, "photo"), eq(media.outcome, "stored")),
      and(MADE, gte(media.position, MADE_PICTURE.position + EMPTY_ANSWERS - 1)),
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

async function storedRow(
  { files }: Pick<JobPorts, "files">,
  { itemId, digestId }: Owed,
  run: Extract<PictureRun, { kind: "made" | "no-picture" }>,
  attempt: number,
) {
  const row = { itemId, role: "photo", ...MADE_PICTURE, alt: "" } as const;

  if (run.kind === "no-picture") return { ...row, outcome: "failed" } as const;

  const stem = itemFileKey(itemId, `${IMAGE_STEM}${String(digestId)}-${String(attempt)}-`);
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

  const began = Date.now();
  const ownPause = and(eq(task, PAUSE), eq(lastRunAt, now));

  await endedRuns(db, sql`${TRIED} and ${longAgo(lastRunAt, DAY_MS, now)}`);

  const library = libraryName(await libraryRead(db));
  const tries = `${TRY}${library}:`;
  const untried = holdsNoRow(db, scheduledRuns, sql`${task} = ${tries} || ${items}.id`);
  const [owed] = await digestWithoutPicture(db, and(SETTLED, untried))
    .orderBy(desc(items.savedAt), desc(items.id))
    .limit(1);

  if (owed === undefined) return;

  if ((await claimingRun(db, PAUSE, now, HOUR_MS, mayDraw(db))).length === 0) return;

  const thisTry = `${tries}${String(owed.itemId)}`;

  await claimingRun(db, thisTry, now, 0, sql`1`);

  const run = await ai.pictures(pictureRequest(owed.title, owed.tags));

  if (run.kind === "failed") return;

  if (run.kind === "not-tried") {
    await db.batch([
      claimingRun(db, PAUSE, now - HOUR_MS + 5 * MINUTE_MS, 0, sql`1`),
      endedRuns(db, eq(task, thisTry)),
    ]);

    return;
  }

  const row = await storedRow(ports, owed, run, now);
  const stillOwed = and(eq(items.id, owed.itemId), eq(digests.id, owed.digestId));
  const stored = db
    .insert(media)
    .values(row)
    .onConflictDoUpdate({
      target: [media.itemId, media.sourceUrl],
      set: run.kind === "made" ? row : { ...row, position: sql`${media.position} + 1` },
    });

  await whileOpen(() =>
    heldBatch(
      db,
      [stored],
      sql`${showsLibrary(library)} and exists ${digestWithoutPicture(db, stillOwed)}
        and exists (select 1 from ${scheduledRuns} where ${ownPause})
        and ${DATABASE_NOW} < ${began + STORE_WITHIN_MS}`,
    ),
  );
  await endedRuns(db, sql`${ownPause}`);
}
