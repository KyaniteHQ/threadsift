import { and, asc, desc, eq, isNotNull, lte, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { DigestId } from "../../../core/contract/digest-schema.ts";
import { digestOn } from "../../../core/digest-state/digest-stored.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { digests, items, topicChecks, topics } from "../../../core/schema/schema.ts";
import {
  EMPTY_FILL,
  disagreementInput,
  extendFill,
  hasNoRoomForAnother,
  sentOf,
} from "./disagreement-fill.ts";
import type { DisagreementFill, ReadTopic } from "./disagreement-fill.ts";
import { decidedPairs } from "./disagreement-pins.ts";
import { DISAGREEMENT_ITEMS } from "./disagreement-task.ts";
import { digestedCount } from "./topic-coverage.ts";

const FIRST_TOPICS = 20;
const TOPICS_PAGE = 250;

export function membersOf(topicId: Readonly<SQLWrapper>): SQL<string | null> {
  return sql`(select group_concat(newest.id || ':' || newest.digest, ',' order by newest.id) from (select member.id as id, kept.id as digest from ${items} as member join ${digests} as kept on kept.item_id = member.id where member.topic_id = ${topicId} order by member.saved_at desc, member.id desc limit ${DISAGREEMENT_ITEMS}) as newest)`;
}

function newestDigestAt(topicId: Readonly<SQLWrapper>): SQL<number> {
  return sql`(select max(kept.created_at) from ${items} as member join ${digests} as kept on kept.item_id = member.id where member.topic_id = ${topicId})`;
}

function touched(topicId: Readonly<SQLWrapper>): SQL {
  return sql`${digestedCount(topicId)} >= 2 and ${membersOf(topicId)} is not (select ${topicChecks.members} from ${topicChecks} where ${topicChecks.topicId} = ${topicId})`;
}

function touchedTopics(db: Database) {
  return db
    .select({ id: topics.id })
    .from(topics)
    .where(touched(topics.id))
    .orderBy(desc(newestDigestAt(topics.id)), asc(topics.id));
}

function newestItemsOf(db: Database, topicIds: ReadonlyArray<number>) {
  const compared = db
    .select({
      topicId: sql<number>`${items.topicId}`.as("topic_id"),
      itemId: sql<number>`${items.id}`.as("item_id"),
      digest: sql<DigestId>`${digests.id}`.as("digest"),
      title: sql<string>`${digests.title}`.as("title"),
      summary: sql<string>`${digests.summary}`.as("summary"),
      place:
        sql<number>`row_number() over (partition by ${items.topicId} order by ${items.savedAt} desc, ${items.id} desc)`.as(
          "place",
        ),
    })
    .from(items)
    .innerJoin(digests, digestOn("stored"))
    .where(and(isNotNull(items.topicId), among(items.topicId, topicIds)))
    .as("compared");

  return db
    .select({
      topicId: compared.topicId,
      name: topics.name,
      members: membersOf(topics.id),
      itemId: compared.itemId,
      digest: compared.digest,
      title: compared.title,
      summary: compared.summary,
    })
    .from(compared)
    .innerJoin(topics, eq(topics.id, compared.topicId))
    .where(lte(compared.place, DISAGREEMENT_ITEMS))
    .orderBy(asc(compared.topicId), asc(compared.place));
}

type ReadRow = Awaited<ReturnType<typeof newestItemsOf>>[number];

function candidateOf(rows: ReadonlyArray<Readonly<ReadRow>>): ReadTopic | null {
  const [first] = rows;

  if (first?.members === null || first === undefined) return null;

  const read = rows.map(({ itemId, digest, title, summary }) => ({
    id: itemId,
    digest,
    title,
    summary,
  }));

  return read.length < 2
    ? null
    : { id: first.topicId, name: first.name, members: first.members, items: read };
}

async function withPage(
  db: Database,
  fill: DisagreementFill,
  topicIds: ReadonlyArray<number>,
): Promise<DisagreementFill> {
  const rows = await newestItemsOf(db, topicIds);

  const byTopic = Map.groupBy(rows, ({ topicId }) => topicId);

  const found = topicIds.flatMap((id) => {
    const candidate = candidateOf(byTopic.get(id) ?? []);

    return candidate === null ? [] : [candidate];
  });

  const decided = await decidedPairs(
    db,
    found.flatMap(({ items: each }) => each.map(({ id }) => id)),
  );

  return extendFill(fill, found, decided);
}

async function gather(
  db: Database,
  fill: DisagreementFill,
  topicIds: ReadonlyArray<number>,
  page = FIRST_TOPICS,
): Promise<DisagreementFill> {
  if (topicIds.length === 0 || hasNoRoomForAnother(fill)) return fill;

  const next = await withPage(db, fill, topicIds.slice(0, page));

  return gather(db, next, topicIds.slice(page), TOPICS_PAGE);
}

export async function readDisagreementInput(db: Database) {
  const touchedIds = (await touchedTopics(db)).map(({ id }) => id);
  const fill = await gather(db, EMPTY_FILL, touchedIds);
  const sent = sentOf(fill);

  return sent.length === 0 ? null : { input: disagreementInput(fill), inputRevision: 0, sent };
}
