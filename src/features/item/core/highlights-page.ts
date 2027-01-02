import { and, count, desc, eq, isNotNull, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { unionAll } from "drizzle-orm/sqlite-core";

import { formatCursor } from "../../../core/contract/highlights-page-contract.ts";
import type {
  Entry,
  EntryKind,
  PageCursor,
} from "../../../core/contract/highlights-page-contract.ts";
import { itemImageOf } from "../../../core/contract/item-image.ts";
import { PAGE_SIZE, pageTail } from "../../../core/contract/paging.ts";
import {
  DIGEST_VIEW_COLUMNS,
  digestOn,
  postLanguage,
} from "../../../core/digest-state/digest-stored.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { itemTitle } from "../../../core/kernel/item-title.ts";
import { digests, highlights, items, notes } from "../../../core/schema/schema.ts";
import { facetCounts, facetQueries, itemConditions } from "./item-filters.ts";
import type { ItemFilters, ItemScope } from "./item-filters.ts";
import { IMAGE_VIEW_COLUMNS } from "./media-reads.ts";
import { matchedEntries } from "./search-rank.ts";
import { shownQuotes } from "./shown-quotes.ts";

interface HighlightsRead {
  readonly entries: ReadonlyArray<Entry>;
  readonly next: string | null;
  readonly counts:
    | ({ readonly total: number; readonly highlights: number; readonly notes: number } & ReturnType<
        typeof facetCounts
      >)
    | null;
}

const ENTRIES = sql`select ${highlights.itemId}, ${highlights.id} as highlight_id from ${highlights} union all select ${notes.itemId}, null from ${notes} where ${notes.body} is not null`;

function foundEntries(entries: SQL): SQL {
  return sql`select item_id as id, count(distinct coalesce(highlight_id, 0)) as units from (${entries}) group by item_id`;
}

function entryTotals(db: Database) {
  return [
    db.select({ count: count() }).from(highlights),
    db.select({ count: count() }).from(notes).where(isNotNull(notes.body)),
  ] as const;
}

function highlightArm(db: Database, filters: Readonly<ItemScope>, hits: SQL | undefined) {
  return db
    .select({
      kind: sql<EntryKind>`'highlight'`.as("entry_kind"),
      id: sql<number>`${highlights.id}`.as("entry_id"),
      text: sql<string>`${highlights.exact}`.as("entry_text"),
      note: sql<string | null>`${highlights.note}`.as("entry_note"),
      found: sql<number>`(${highlights.status} = 'attached')`.as("entry_found"),
      inPost: sql<number>`(${highlights.commentId} is null)`.as("entry_in_post"),
      date: sql<number>`${highlights.createdAt}`.as("entry_date"),
      itemId: sql<number>`${highlights.itemId}`.as("entry_item"),
    })
    .from(highlights)
    .innerJoin(items, eq(items.id, highlights.itemId))
    .where(
      and(
        itemConditions(filters),
        hits && sql`${highlights.id} in (select highlight_id from (${hits}))`,
      ),
    );
}

function noteArm(db: Database, filters: Readonly<ItemScope>, hits: SQL | undefined) {
  return db
    .select({
      kind: sql<EntryKind>`'note'`.as("entry_kind"),
      id: sql<number>`${notes.itemId}`.as("entry_id"),
      text: sql<string>`${notes.body}`.as("entry_text"),
      note: sql<null>`cast(null as text)`.as("entry_note"),
      found: sql<number>`1`.as("entry_found"),
      inPost: sql<number>`0`.as("entry_in_post"),
      date: sql<number>`${notes.updatedAt}`.as("entry_date"),
      itemId: sql<number>`${notes.itemId}`.as("entry_item"),
    })
    .from(notes)
    .innerJoin(items, eq(items.id, notes.itemId))
    .where(
      and(
        isNotNull(notes.body),
        itemConditions(filters),
        hits && sql`${notes.itemId} in (select item_id from (${hits}) where highlight_id is null)`,
      ),
    );
}

function pageQuery(
  db: Database,
  filters: Readonly<ItemScope>,
  hits: SQL | undefined,
  cursor: PageCursor | null,
) {
  const entries = unionAll(highlightArm(db, filters, hits), noteArm(db, filters, hits)).as(
    "entries",
  );

  const before =
    cursor === null
      ? undefined
      : sql`(${entries.date}, ${entries.kind}, ${entries.id}) < (${cursor.date}, ${cursor.kind}, ${cursor.id})`;

  const page = db
    .select()
    .from(entries)
    .where(before)
    .orderBy(desc(entries.date), desc(entries.kind), desc(entries.id))
    .limit(PAGE_SIZE + 1)
    .as("page");

  return db
    .select({
      kind: page.kind,
      id: page.id,
      text: page.text,
      note: page.note,
      found: page.found,
      language: sql<string | null>`case when ${page.inPost} then ${postLanguage()} end`.as(
        "entry_language",
      ),
      date: page.date,
      itemId: items.id,
      source: items.source,
      title: itemTitle(),
      titleLanguage: sql<string | null>`${digests.language}`.as("title_language"),
      savedAt: items.savedAt,
      topicColor: DIGEST_VIEW_COLUMNS.digestTopicColor,
      ...IMAGE_VIEW_COLUMNS,
    })
    .from(page)
    .innerJoin(items, eq(items.id, page.itemId))
    .leftJoin(digests, digestOn("current"))
    .orderBy(desc(page.date), desc(page.kind), desc(page.id));
}

type Row = Awaited<ReturnType<typeof pageQuery>>[number];

function entryOf(row: Readonly<Row>): Entry {
  const item = {
    id: row.itemId,
    source: row.source,
    title: row.title,
    titleLanguage: row.titleLanguage,
    topicColor: row.topicColor,
    image: itemImageOf(row),
    savedAt: row.savedAt,
  };
  const shared = { id: row.id, text: row.text, date: row.date, item };

  return row.kind === "highlight"
    ? {
        kind: "highlight",
        ...shared,
        note: row.note,
        found: row.found === 1,
        language: row.language,
      }
    : { kind: "note", ...shared };
}

async function pageOf(db: Database, rows: ReadonlyArray<Row>) {
  const { items: entries, next } = pageTail(
    rows.map((row) => entryOf(row)),
    PAGE_SIZE,
    formatCursor,
  );
  const { byHighlight } = await shownQuotes(db, {
    highlights: entries.filter((entry) => entry.kind === "highlight" && entry.found),
    newestOfItems: [],
  });

  for (const entry of entries) {
    if (entry.kind === "highlight") entry.text = byHighlight.get(entry.id)?.shown ?? entry.text;
  }

  return { entries, next };
}

export async function highlightsPage(
  db: Database,
  filters: Readonly<ItemFilters>,
  cursor: PageCursor | null,
): Promise<HighlightsRead> {
  const hits = filters.terms.length === 0 ? undefined : matchedEntries(filters.terms);

  if (cursor !== null) {
    return { ...(await pageOf(db, await pageQuery(db, filters, hits, cursor))), counts: null };
  }

  const [rows, [highlightTotal], [noteTotal], ...counted] = await db.batch([
    pageQuery(db, filters, hits, null),
    ...entryTotals(db),
    ...facetQueries(db, filters, foundEntries(hits ?? ENTRIES)),
  ]);

  const highlightCount = highlightTotal?.count ?? 0;
  const noteCount = noteTotal?.count ?? 0;

  return {
    ...(await pageOf(db, rows)),
    counts: {
      total: highlightCount + noteCount,
      highlights: highlightCount,
      notes: noteCount,
      ...facetCounts(counted),
    },
  };
}
