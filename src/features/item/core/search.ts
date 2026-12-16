import { and, eq, inArray, not, notExists, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { alias } from "drizzle-orm/sqlite-core";

import { codePointCount } from "../../../core/contract/code-points.ts";
import { utf8Length } from "../../../core/contract/encoding.ts";
import type { Database } from "../../../core/kernel/database.ts";
import {
  digestOn,
  hasAheadDigest,
  holdsTitleAndSummary,
} from "../../../core/kernel/digest-stored.ts";
import { digests, highlights, itemTags, items, searchParts } from "../../../core/kernel/schema.ts";
import type { SearchPartKind } from "../../../core/kernel/search-tables.ts";
import { jsonArrays } from "../../thread/core/thread-rows.ts";
import { chunkPostText } from "./search-chunks.ts";
import { foldedPart } from "./search-fold.ts";
import { PART_GROUPS } from "./search-part-groups.ts";

export const siblingTags = alias(itemTags, "sibling");

const JSON_PART_BYTES = 100_000;

interface Part {
  readonly kind: SearchPartKind;
  readonly body: string;
}

export interface TagParts {
  readonly itemId: number;
  readonly names: ReadonlyArray<string>;
}

function termQueries(terms: ReadonlyArray<string>): ReadonlyArray<string> {
  return terms.map((term) => (codePointCount(term) === 1 ? `"${term}"` : `"${term}"*`));
}

export function matching(terms: ReadonlyArray<string>): SQL {
  const wanted = JSON.stringify(termQueries(terms));

  return sql`${items.id} in (select ${searchParts.itemId} from json_each(${wanted}) as wanted join search_index on search_index match wanted.value join ${searchParts} on ${searchParts.id} = search_index.rowid group by ${searchParts.itemId} having count(distinct wanted.key) = ${terms.length})`;
}

export function partMatching(terms: ReadonlyArray<string>): SQL {
  const query = termQueries(terms).join(" ");

  return sql`${searchParts.id} in (select rowid from search_index where search_index match ${query})`;
}

function ownersIn(db: Database, scope: Readonly<SQLWrapper>) {
  return db
    .select({ id: items.id })
    .from(items)
    .where(sql`${scope}`);
}

function replacing(
  db: Database,
  scope: Readonly<SQLWrapper>,
  kinds: ReadonlyArray<SearchPartKind>,
) {
  const owners = ownersIn(db, scope);

  return db
    .delete(searchParts)
    .where(and(inArray(searchParts.itemId, owners), inArray(searchParts.kind, kinds)));
}

function written(
  db: Database,
  scope: Readonly<SQLWrapper>,
  { kind, body }: Readonly<Part>,
  also?: SQL,
) {
  return db.insert(searchParts).select(
    db
      .select({
        id: sql<null>`null`.as("id"),
        itemId: items.id,
        kind: sql<SearchPartKind>`${kind}`.as("kind"),
        body: sql<string>`${body}`.as("body"),
        highlightId: sql<null>`null`.as("highlight_id"),
        folded: sql<string>`${foldedPart(body)}`.as("folded"),
      })
      .from(items)
      .where(and(sql`${scope}`, also)),
  );
}

function writtenFromJson(
  db: Database,
  scope: Readonly<SQLWrapper>,
  kind: SearchPartKind,
  json: string,
  also?: SQL,
) {
  return db.insert(searchParts).select(
    db
      .select({
        id: sql<null>`null`.as("id"),
        itemId: items.id,
        kind: sql<SearchPartKind>`${kind}`.as("kind"),
        body: sql<string>`json_extract(part.value, '$.b')`.as("body"),
        highlightId: sql<null>`null`.as("highlight_id"),
        folded: sql<string>`json_extract(part.value, '$.f')`.as("folded"),
      })
      .from(items)
      .innerJoin(
        sql`json_each(${json}) as part`,
        sql`coalesce(json_extract(part.value, '$.i'), ${items.id}) = ${items.id}`,
      )
      .where(and(sql`${scope}`, also)),
  );
}

function manyWritten(
  db: Database,
  scope: Readonly<SQLWrapper>,
  kind: SearchPartKind,
  bodies: ReadonlyArray<{ readonly itemId?: number; readonly body: string }>,
  also?: SQL,
) {
  const large = bodies.filter(({ body }) => utf8Length(body) > JSON_PART_BYTES);
  const small = bodies.filter(({ body }) => utf8Length(body) <= JSON_PART_BYTES);

  const jsons = jsonArrays(
    small.map(({ itemId, body }) => JSON.stringify({ i: itemId, b: body, f: foldedPart(body) })),
  );

  return [
    ...large.map(({ body }) => written(db, scope, { kind, body }, also)),
    ...jsons.map((json) => writtenFromJson(db, scope, kind, json, also)),
  ];
}

export function fetchedPartWrites(
  db: Database,
  scope: Readonly<SQLWrapper>,
  {
    title,
    postText,
  }: Readonly<{ title?: string | null | undefined; postText?: string | null | undefined }>,
): ReadonlyArray<BatchItem<"sqlite">> {
  const titled =
    title === undefined
      ? []
      : [
          replacing(db, scope, PART_GROUPS.title),
          ...(title === null || title === ""
            ? []
            : [written(db, scope, { kind: "title", body: title })]),
        ];

  if (postText === undefined) return titled;

  return [
    ...titled,
    replacing(db, scope, PART_GROUPS.postText),
    ...(postText === null ? [] : chunkPostText(postText)).map((body) =>
      written(db, scope, { kind: "post-text", body }),
    ),
  ];
}

export function commentPartWrites(
  db: Database,
  scope: Readonly<SQLWrapper>,
  bodies: ReadonlyArray<string>,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    replacing(db, scope, PART_GROUPS.comments),
    ...manyWritten(
      db,
      scope,
      "comment",
      bodies.flatMap((body) => chunkPostText(body)).map((body) => ({ body })),
    ),
  ];
}

export function tagPartWrites(
  db: Database,
  scope: Readonly<SQLWrapper>,
  parts: ReadonlyArray<Readonly<TagParts>>,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    replacing(db, scope, PART_GROUPS.tags),
    ...manyWritten(
      db,
      scope,
      "tags",
      parts.map(({ itemId, names }) => ({ itemId, body: names.join("\n") })),
      not(hasAheadDigest(items.id)),
    ),
  ];
}

export function digestPartWrites(
  db: Database,
  scope: Readonly<SQLWrapper>,
  { title, summary }: Readonly<{ title: string | null; summary: string | null }>,
  tagNames: ReadonlyArray<string>,
): ReadonlyArray<BatchItem<"sqlite">> {
  const current = sql`exists (select 1 from ${digests} where ${digestOn("current")} and ${holdsTitleAndSummary()})`;

  return [
    replacing(db, scope, PART_GROUPS.digest),
    ...(title === null || summary === null
      ? []
      : [
          written(db, scope, { kind: "digest-title", body: title }, current),
          written(db, scope, { kind: "summary", body: summary }, current),
        ]),
    ...(tagNames.length === 0
      ? []
      : [
          written(
            db,
            scope,
            { kind: "tags", body: tagNames.join("\n") },
            not(hasAheadDigest(items.id)),
          ),
        ]),
  ];
}

export function highlightPartWrites(
  db: Database,
  scope: Readonly<SQLWrapper>,
  exacts: ReadonlyArray<string>,
) {
  const owners = ownersIn(db, scope);

  const current = db
    .select({ one: sql`1` })
    .from(highlights)
    .where(and(eq(highlights.id, searchParts.highlightId), eq(highlights.exact, searchParts.body)));

  const indexed = db
    .select({ one: sql`1` })
    .from(searchParts)
    .where(eq(searchParts.highlightId, highlights.id));

  return [
    db
      .delete(searchParts)
      .where(
        and(
          inArray(searchParts.itemId, owners),
          eq(searchParts.kind, PART_GROUPS.highlights[0]),
          notExists(current),
        ),
      ),
    ...[...new Set(exacts)].map((exact) =>
      db.insert(searchParts).select(
        db
          .select({
            id: sql<null>`null`.as("id"),
            itemId: items.id,
            kind: sql<SearchPartKind>`'highlight'`.as("kind"),
            body: sql<string>`${exact}`.as("body"),
            highlightId: highlights.id,
            folded: sql<string>`${foldedPart(exact)}`.as("folded"),
          })
          .from(highlights)
          .innerJoin(items, sql`${items.id} = ${highlights.itemId}`)
          .where(and(sql`${scope}`, eq(highlights.exact, exact), notExists(indexed)))
          .orderBy(highlights.id),
      ),
    ),
  ] as const;
}

export function notePartWrites(db: Database, scope: Readonly<SQLWrapper>, body: string | null) {
  return [
    replacing(db, scope, PART_GROUPS.notes),
    ...(body === null ? [] : [written(db, scope, { kind: "note", body })]),
  ] as const;
}

export function repositoryPartWrites(
  db: Database,
  scope: Readonly<SQLWrapper>,
  body: string | null,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    replacing(db, scope, PART_GROUPS.repository),
    ...(body === null || body === "" ? [] : [written(db, scope, { kind: "repository", body })]),
  ];
}
