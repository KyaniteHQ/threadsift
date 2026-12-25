import { eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { hasAheadDigest } from "../digest-state/digest-stored.ts";
import { disagreementInTopic } from "../digest-state/disagreement-sql.ts";
import type { Database } from "../kernel/database.ts";
import { itemTitle } from "../kernel/item-title.ts";
import {
  digests,
  disagreementPins,
  items,
  logEntries,
  relatedItems,
  topics,
} from "../schema/schema.ts";
import { logMonthAt, logMonthColumn } from "../schema/vault-log-month.ts";
import type { VaultKind } from "../schema/vault-subject.ts";
import { vaultSettings } from "../schema/vault-tables.ts";
import { queueVaultNote, queueVaultNotes } from "./vault-queue.ts";

type When = Readonly<SQLWrapper>;

function itemNotes(db: Database, when: When) {
  return queueVaultNotes(db, { kind: "item", key: items.id, from: items, when });
}

function topicNotes(db: Database, when: When) {
  return queueVaultNotes(db, { kind: "topic", key: topics.id, from: topics, when });
}

function indexNote(db: Database, when: When) {
  return queueVaultNote(db, { kind: "index" }, when);
}

function logNote(db: Database, when: When) {
  return queueVaultNote(db, { kind: "log" }, when);
}

function logMonthNotes(db: Database, when: When) {
  const months = db
    .selectDistinct({ month: logMonthColumn(logEntries.at).as("month") })
    .from(logEntries)
    .where(sql`${when}`)
    .as("months");

  return queueVaultNotes(db, {
    kind: "log-month",
    key: sql`months.month`,
    from: sql`${months}`,
    when: sql`months.month is not null`,
  });
}

function topicOfItem(itemId: number) {
  return sql`(select ${items.topicId} from ${items} where ${items.id} = ${itemId})`;
}

function linkingItemNotes(db: Database, targets: When) {
  return itemNotes(
    db,
    sql`${items.id} in (select ${relatedItems.itemId} from ${relatedItems} where ${relatedItems.relatedId} in (${targets}))`,
  );
}

function dependentsOfItem(db: Database, itemId: number) {
  const topic = topicOfItem(itemId);

  return [
    topicNotes(db, eq(topics.id, topic)),
    indexNote(db, sql`${topic} is not null`),
    logMonthNotes(db, eq(logEntries.itemId, itemId)),
    linkingItemNotes(db, sql`select ${itemId}`),
  ] as const;
}

type EveryKind<Kinds extends ReadonlyArray<VaultKind>> = [
  Exclude<VaultKind, Kinds[number]>,
] extends [never]
  ? Kinds
  : never;

const QUEUE_ORDER = ["item", "topic", "index", "log-month", "log"] as const;

const LIBRARY_ORDER: EveryKind<typeof QUEUE_ORDER> = QUEUE_ORDER;

const WHOLE_LIBRARY = {
  item: (db) => itemNotes(db, sql`1`),
  topic: (db) => topicNotes(db, sql`1`),
  index: (db) => indexNote(db, sql`1`),
  "log-month": (db) => logMonthNotes(db, sql`1`),
  log: (db) => logNote(db, sql`1`),
} as const satisfies Readonly<Record<VaultKind, (db: Database) => BatchItem<"sqlite">>>;

export const STALE = {
  itemChanged: (db: Database, when: When) => [itemNotes(db, when)] as const,

  fetchedTitle(
    db: Database,
    item: When,
    { title, replaces }: Readonly<{ title: string | null | undefined; replaces: boolean }>,
  ) {
    const dropsDigest = replaces ? hasAheadDigest(items.id) : sql`0`;
    const retitled =
      title === undefined
        ? sql`0`
        : sql`${digests.title} is null and ${items.title} is not ${title}`;
    const changed = db
      .select({ id: items.id, topic: items.topicId })
      .from(items)
      .leftJoin(digests, eq(digests.itemId, items.id))
      .where(sql`${item} and (${dropsDigest} or ${retitled})`)
      .as("changed_title");

    return [
      topicNotes(db, sql`${topics.id} in (select topic_id from ${changed})`),
      linkingItemNotes(db, sql`select id from ${changed}`),
    ] as const;
  },

  digestLinked(
    db: Database,
    { itemId, title, topicKey }: Readonly<{ itemId: number; title: string; topicKey: string }>,
  ) {
    const oldTopic = topicOfItem(itemId);
    const nextTopic = sql`(select ${topics.id} from ${topics} where ${topics.key} = ${topicKey})`;
    const moved = sql`${oldTopic} is not ${nextTopic}`;
    const titleChanged = sql`(select ${itemTitle()} from ${items} left join ${digests} on ${digests.itemId} = ${items.id} where ${items.id} = ${itemId}) is not ${title}`;
    const agreementChanged = sql`exists (select 1 from ${disagreementPins} where ${disagreementInTopic(oldTopic)} and (${disagreementPins.lowItemId} = ${itemId} or ${disagreementPins.highItemId} = ${itemId}))`;

    return [
      topicNotes(
        db,
        sql`${topics.id} in (${oldTopic}, ${nextTopic}) and (${moved} or ${titleChanged} or ${agreementChanged})`,
      ),
      indexNote(db, moved),
      linkingItemNotes(db, sql`select ${itemId} where ${titleChanged}`),
    ] as const;
  },

  topicMoved(
    db: Database,
    {
      loser,
      survivor,
      moving,
    }: Readonly<{ loser: number; survivor: number; moving: SQL | undefined }>,
  ) {
    const moved = sql`exists (select 1 from ${items} where ${moving})`;

    return [
      itemNotes(db, sql`${moving}`),
      topicNotes(db, sql`${topics.id} in (${loser}, ${survivor}) and ${moved}`),
      indexNote(db, moved),
    ] as const;
  },

  topicMerged(db: Database, { from, gone }: Readonly<{ from: number; gone: When }>) {
    return [topicNotes(db, sql`${topics.id} = ${from} and ${gone}`), indexNote(db, gone)] as const;
  },

  overviewText: (db: Database, topicId: number) =>
    [topicNotes(db, eq(topics.id, topicId))] as const,

  overviewLine: (db: Database) => [indexNote(db, sql`1`)] as const,

  disagreementAccepted: (db: Database, itemId: number, kept: BatchItem<"sqlite">) =>
    [kept, topicNotes(db, sql`${topics.id} = ${topicOfItem(itemId)} and changes() > 0`)] as const,

  itemDeleted: (db: Database, itemId: number) =>
    [itemNotes(db, eq(items.id, itemId)), ...dependentsOfItem(db, itemId)] as const,

  itemDependents: dependentsOfItem,

  logAppended: (db: Database, at: number) =>
    [queueVaultNote(db, { kind: "log-month", month: logMonthAt(at) }, sql`changes() > 0`)] as const,

  monthNoteListed: (db: Database, held: When) => [logNote(db, held)] as const,

  library: (db: Database) =>
    [
      ...LIBRARY_ORDER.map((kind) => WHOLE_LIBRARY[kind](db)),
      db.update(vaultSettings).set({ scanPending: true }),
    ] as const,
};
