import { and, asc, eq, gt, isNotNull, sql } from "drizzle-orm";

import { DAY_MS, MINUTE_MS } from "../../../core/contract/time-units.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import {
  claimingRun,
  endedRuns,
  lastRunOf,
  notedRun,
  runsNamed,
} from "../../../core/jobs/scheduled-run.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { evenIfOvertaken } from "../../../core/kernel/guards.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { holdsNoRestore } from "../../../core/library-hold/restore-hold.ts";
import { items, restoreRuns, scheduledRuns } from "../../../core/schema/schema.ts";
import { POST_TEXT_FILE, readPostTextWithin } from "./post-text.ts";

const LOST = "text-lost/";

const CHECK_TASK = "text-check";

const ROUND_TASK = "text-check-round";

const PLACE_TASK = "text-check-place";

const CHECK_EVERY_MS = 10 * MINUTE_MS;

const CHECKED_TOGETHER = 10;

const LOST_SHOWN = 3;

const KEY_OF_LOST = sql`substr(${scheduledRuns.task}, ${LOST.length + 1})`;

export function lostTextsRead(db: Database) {
  return db
    .select({ id: items.id, title: items.title })
    .from(scheduledRuns)
    .innerJoin(items, sql`${items.postTextKey} = ${KEY_OF_LOST}`)
    .where(
      sql`${runsNamed(LOST)} and ${scheduledRuns.lastRunAt} > (select coalesce(max(${restoreRuns.createdAt}), 0) from ${restoreRuns} where ${restoreRuns.wrote} = 1)`,
    )
    .orderBy(asc(scheduledRuns.task))
    .limit(LOST_SHOWN);
}

export async function checkTexts(
  { db, files }: Pick<JobPorts, "db" | "files">,
  now: number,
): Promise<void> {
  const claimed = await claimingRun(
    db,
    CHECK_TASK,
    now,
    CHECK_EVERY_MS,
    sql`${holdsNoRestore(db)} and exists (select 1 from ${items} where ${isNotNull(items.postTextKey)}) and coalesce(${lastRunOf(ROUND_TASK)} not between ${now - DAY_MS} and ${now}, true)`,
  );

  if (claimed.length === 0) return;

  const after = sql<number>`coalesce(${lastRunOf(PLACE_TASK)}, 0)`;
  const held = await db
    .select({ id: items.id, ...POST_TEXT_FILE })
    .from(items)
    .where(and(isNotNull(items.postTextKey), gt(items.id, after)))
    .orderBy(asc(items.id))
    .limit(CHECKED_TOGETHER);
  const checked = await Promise.all(
    held.map(async ({ id, postTextKey, textLocation }) => {
      if (postTextKey === null) return [];

      const { kind } = await readPostTextWithin(files, id, postTextKey, 0, textLocation);

      return [{ task: `${LOST}${postTextKey}`, lost: kind === "lost" }];
    }),
  );
  const [lost, found] = [true, false].map((which) =>
    checked.flat().flatMap((each) => (each.lost === which ? [each.task] : [])),
  );
  const last = held.length < CHECKED_TOGETHER ? undefined : held.at(-1)?.id;

  const roundEnds = [
    endedRuns(db, eq(scheduledRuns.task, PLACE_TASK)),
    notedRun(db, ROUND_TASK, now),
    endedRuns(
      db,
      sql`${runsNamed(LOST)} and not exists (select 1 from ${items} where ${items.postTextKey} = ${KEY_OF_LOST})`,
    ),
  ];
  await db.batch(
    evenIfOvertaken([
      endedRuns(db, among(scheduledRuns.task, found ?? [])),
      ...(lost ?? []).map((task) => notedRun(db, task, now, holdsNoRestore(db))),
      ...(last === undefined ? roundEnds : [notedRun(db, PLACE_TASK, last)]),
    ]),
  );
}
