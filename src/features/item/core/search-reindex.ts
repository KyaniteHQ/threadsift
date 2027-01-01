import { asc, eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { pause } from "../../../core/contract/pause.ts";
import { searchText } from "../../../core/contract/search-terms.ts";
import { MINUTE_MS, SECOND_MS } from "../../../core/contract/time-units.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { endedRuns, firstRun, lastRunOf, notedRun } from "../../../core/jobs/scheduled-run.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { jsonArrays } from "../../../core/kernel/json-arrays.ts";
import { among, longAgo } from "../../../core/kernel/sql-expressions.ts";
import {
  libraryName,
  libraryRead,
  showsLibrary,
} from "../../../core/library-hold/library-identity.ts";
import {
  heldBatch,
  holdsNoRestore,
  isClosed,
  whileOpen,
} from "../../../core/library-hold/restore-hold.ts";
import { itemRevisions, items, scheduledRuns, searchParts } from "../../../core/schema/schema.ts";
import { itemsUnchanged } from "./item-rows.ts";
import { POST_TEXT_FILE, postTextOf } from "./post-text.ts";
import { areJoined } from "./search-chunks.ts";
import { shownSteps } from "./search-shown.ts";

const INDEX_FORM = "search-index/1/";

const SEEN = `${INDEX_FORM}seen`;

const PLACE = `${INDEX_FORM}place`;

const DONE = `${INDEX_FORM}done`;

const PREVIOUS_BUILD_ENDS_MS = 15 * MINUTE_MS;

const STEP_ITEMS = 100;

const STEP_BYTES = 500_000;

const STEPS_MAX = 20;

const STEPPING_MS = 10 * SECOND_MS;

const PAUSE_UNITS = 100_000;

type SearchPorts = Pick<JobPorts, "db" | "files">;

function stateRead(db: Database, now: number) {
  return db
    .select({
      seen: sql<number | null>`${lastRunOf(SEEN)}`.as("seen_at"),
      place: sql<number | null>`${lastRunOf(PLACE)}`.as("place_at"),
      starts:
        sql<boolean>`${lastRunOf(DONE)} is null and ${lastRunOf(SEEN)} is null and ${holdsNoRestore(db)}`
          .mapWith(Boolean)
          .as("starts"),
      begins:
        sql<boolean>`${lastRunOf(DONE)} is null and ${holdsNoRestore(db)} and coalesce(${longAgo(lastRunOf(SEEN), PREVIOUS_BUILD_ENDS_MS, now)}, false)`
          .mapWith(Boolean)
          .as("begins"),
    })
    .from(sql`(select 1) as one`);
}

type State = Awaited<ReturnType<typeof stateRead>>[number];

function rowsRead(db: Database) {
  const next = sql`select ${searchParts.itemId} as item_id, sum(octet_length(${searchParts.body})) as bytes from ${searchParts} where ${searchParts.itemId} > coalesce(${lastRunOf(PLACE)}, 0) and ${searchParts.kind} = 'post-text' group by ${searchParts.itemId} order by ${searchParts.itemId} limit ${STEP_ITEMS}`;

  return db
    .select({
      id: searchParts.id,
      itemId: sql<number>`${searchParts.itemId}`.as("part_item"),
      body: searchParts.body,
      source: items.source,
      revision: itemRevisions.revision,
    })
    .from(
      sql`(with next as materialized (${next}) select item_id, bytes, sum(bytes) over (order by item_id) as total from next) as held`,
    )
    .innerJoin(
      searchParts,
      sql`${searchParts.itemId} = held.item_id and ${searchParts.kind} = 'post-text'`,
    )
    .innerJoin(items, eq(items.id, searchParts.itemId))
    .innerJoin(itemRevisions, eq(itemRevisions.itemId, searchParts.itemId))
    .where(sql`held.total <= ${STEP_BYTES} or held.total = held.bytes`)
    .orderBy(asc(searchParts.itemId), asc(searchParts.id));
}

type PartRead = Awaited<ReturnType<typeof rowsRead>>[number];

interface Refolded {
  readonly id: number;
  readonly words: string;
}

async function wholeText(
  { db, files }: SearchPorts,
  itemId: number,
  bodies: ReadonlyArray<string>,
): Promise<string | null> {
  if (areJoined(bodies)) return bodies.join("");

  const [stored] = await db
    .select({ postText: items.postText, ...POST_TEXT_FILE })
    .from(items)
    .where(eq(items.id, itemId));

  return stored === undefined ? null : postTextOf(files, itemId, stored);
}

async function itemRefolded(
  ports: SearchPorts,
  itemId: number,
  parts: ReadonlyArray<PartRead>,
): Promise<ReadonlyArray<Refolded>> {
  const bodies = parts.map(({ body }) => body);
  const steps = shownSteps(parts[0]?.source, await wholeText(ports, itemId, bodies), bodies);
  let step = steps.next();

  while (step.done !== true) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- requests run between two pieces of a long text.
    await pause(0, null);
    step = steps.next();
  }

  const shown = step.value;

  if (bodies.every((body, at) => body === shown[at])) return [];

  const refolded: Array<Refolded> = [];

  for (const [at, { id, body }] of parts.entries()) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- requests run between two parts of a long text.
    if (body.length > PAUSE_UNITS) await pause(0, null);

    refolded.push({ id, words: searchText(shown[at] ?? body) });
  }

  return refolded;
}

function partsRefolded(db: Database, parts: ReadonlyArray<Refolded>) {
  if (parts.length === 0) return [];

  return [
    ...jsonArrays(parts.map(({ id, words }) => JSON.stringify([id, words]))).map((json) =>
      db.insert(searchParts).select(
        db
          .select({
            id: sql<null>`null`.as("id"),
            itemId: searchParts.itemId,
            kind: searchParts.kind,
            body: searchParts.body,
            highlightId: searchParts.highlightId,
            folded: sql<string>`json_extract(part.value, '$[1]')`.as("folded"),
          })
          .from(sql`json_each(${json}) as part`)
          .crossJoin(searchParts)
          .where(sql`${searchParts.id} = json_extract(part.value, '$[0]')`)
          .orderBy(sql`part.key`),
      ),
    ),
    db.delete(searchParts).where(
      among(
        searchParts.id,
        parts.map(({ id }) => id),
      ),
    ),
  ];
}

function stands({ seen, place }: State): SQL {
  return sql`${lastRunOf(DONE)} is null and ${lastRunOf(SEEN)} is ${seen} and ${lastRunOf(PLACE)} is ${place}`;
}

async function stepped(ports: SearchPorts, now: number): Promise<boolean> {
  const { db } = ports;
  const [identity, [state], rows] = await db.batch([
    libraryRead(db),
    stateRead(db, now),
    rowsRead(db),
  ]);

  if (state?.begins !== true) return false;

  const last = rows.at(-1)?.itemId;
  const byItem = [...Map.groupBy(rows, ({ itemId }) => itemId)];
  const refolded = await Promise.all(
    byItem.map(([itemId, parts]) => itemRefolded(ports, itemId, parts)),
  );

  const writes =
    last === undefined
      ? [notedRun(db, DONE, now), endedRuns(db, among(scheduledRuns.task, [SEEN, PLACE]))]
      : [...partsRefolded(db, refolded.flat()), notedRun(db, PLACE, last)];
  const read = rows.map(({ itemId: id, revision }) => ({ id, revision }));
  const holds = sql`${showsLibrary(libraryName(identity))} and ${stands(state)} and ${itemsUnchanged(read)}`;
  const wrote = await whileOpen(() => heldBatch(db, writes, holds));

  return last !== undefined && wrote !== null && !isClosed(wrote);
}

export async function rebuildSearch(ports: SearchPorts, now: number): Promise<void> {
  const { db } = ports;
  const [state] = await stateRead(db, now);

  if (state?.starts === true) {
    await firstRun(db, SEEN, now, sql`${lastRunOf(DONE)} is null and ${holdsNoRestore(db)}`);
  }

  if (state?.begins !== true) return;

  const started = Date.now();

  for (let steps = 0; steps < STEPS_MAX && Date.now() - started < STEPPING_MS; steps += 1) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- each step begins where the one before it ended.
    if (!(await stepped(ports, now))) return;
  }
}
