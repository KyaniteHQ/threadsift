import { and, eq, isNull, not, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { codePointCount } from "../../../core/contract/code-points.ts";
import type { Digest } from "../../../core/contract/digest-schema.ts";
import { utf8Length } from "../../../core/contract/encoding.ts";
import type { Repository } from "../../../core/contract/item-detail-wire.ts";
import { digestOn, hasAheadDigest } from "../../../core/digest-state/digest-stored.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { jsonArrays } from "../../../core/kernel/json-arrays.ts";
import { inArray, among } from "../../../core/kernel/sql-expressions.ts";
import { digests, items, searchParts } from "../../../core/schema/schema.ts";
import type { SearchPartKind } from "../../../core/schema/search-tables.ts";
import { partChunks, partFolded } from "./search-chunks.ts";
import { PART_GROUPS } from "./search-part-groups.ts";

const JSON_PART_BYTES = 100_000;

type Part = Readonly<Pick<typeof searchParts.$inferSelect, "kind" | "body">>;

interface PartBody {
  readonly itemId?: number;
  readonly body: string;
}

export type OwnBody = Required<PartBody>;

function termQueries(terms: ReadonlyArray<string>): ReadonlyArray<string> {
  return terms.map((term) => (codePointCount(term) === 1 ? `"${term}"` : `"${term}"*`));
}

export function matching(terms: ReadonlyArray<string>): SQL {
  const wanted = JSON.stringify(termQueries(terms));

  return sql`${items.id} in (select ${searchParts.itemId} from json_each(${wanted}) as wanted join search_words on search_words match wanted.value join ${searchParts} on ${searchParts.id} = search_words.rowid group by ${searchParts.itemId} having count(distinct wanted.key) = ${terms.length})`;
}

export function partMatching(terms: ReadonlyArray<string>): SQL {
  const query = termQueries(terms).join(" ");

  return sql`${searchParts.id} in (select rowid from search_words where search_words match ${query})`;
}

export function ownersIn(db: Database, scope: Readonly<SQLWrapper>) {
  return db
    .select({ id: items.id })
    .from(items)
    .where(sql`${scope}`);
}

export function replacing(
  db: Database,
  scope: Readonly<SQLWrapper>,
  kinds: ReadonlyArray<SearchPartKind>,
) {
  const owners = ownersIn(db, scope);

  return db
    .delete(searchParts)
    .where(and(inArray(searchParts.itemId, owners), among(searchParts.kind, kinds)));
}

export function itemPartsDropped(
  db: Database,
  itemId: number,
  kinds: ReadonlyArray<SearchPartKind>,
) {
  return db
    .delete(searchParts)
    .where(and(eq(searchParts.itemId, itemId), among(searchParts.kind, kinds)));
}

function partColumns(kind: SearchPartKind, body: SQL<string>, folded: SQL<string>) {
  return {
    id: sql<null>`null`.as("id"),
    itemId: items.id,
    kind: sql<SearchPartKind>`${kind}`.as("kind"),
    body: body.as("body"),
    highlightId: sql<null>`null`.as("highlight_id"),
    folded: folded.as("folded"),
  };
}

function jsonPartColumns(kind: SearchPartKind) {
  return partColumns(
    kind,
    sql`json_extract(part.value, '$.b')`,
    sql`json_extract(part.value, '$.f')`,
  );
}

function written(
  db: Database,
  scope: Readonly<SQLWrapper>,
  { kind, body }: Readonly<Part>,
  also?: SQL,
) {
  return db.insert(searchParts).select(
    db
      .select(partColumns(kind, sql`${body}`, sql`${partFolded(kind, body)}`))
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
      .select(jsonPartColumns(kind))
      .from(items)
      .innerJoin(
        sql`json_each(${json}) as part`,
        sql`coalesce(json_extract(part.value, '$.i'), ${items.id}) = ${items.id}`,
      )
      .where(and(sql`${scope}`, also)),
  );
}

function ownWrittenFromJson(db: Database, kind: SearchPartKind, json: string, also?: SQL) {
  return db.insert(searchParts).select(
    db
      .select(jsonPartColumns(kind))
      .from(sql`json_each(${json}) as part`)
      .crossJoin(items)
      .where(and(sql`${items.id} = json_extract(part.value, '$.i')`, also)),
  );
}

function bySize<Body extends PartBody>(kind: SearchPartKind, bodies: ReadonlyArray<Body>) {
  const small = bodies.filter(({ body }) => utf8Length(body) <= JSON_PART_BYTES);

  return {
    large: bodies.filter(({ body }) => utf8Length(body) > JSON_PART_BYTES),
    jsons: jsonArrays(
      small.map(({ itemId, body }) =>
        JSON.stringify({ i: itemId, b: body, f: partFolded(kind, body) }),
      ),
    ),
  };
}

export function ownPartWrites(
  db: Database,
  kind: SearchPartKind,
  bodies: ReadonlyArray<Readonly<OwnBody>>,
  also?: SQL,
): ReadonlyArray<BatchItem<"sqlite">> {
  const held = bodies.map(({ itemId, body }) => ({ itemId, chunks: partChunks(kind, body) }));
  const whole = held.flatMap(({ itemId, chunks }) =>
    chunks.length === 1 ? chunks.map((body) => ({ itemId, body })) : [],
  );
  const split = held.filter(({ chunks }) => chunks.length > 1);
  const { large, jsons } = bySize(kind, whole);

  return [
    ...split.flatMap(({ itemId, chunks }) =>
      chunks.map((body) => written(db, eq(items.id, itemId), { kind, body }, also)),
    ),
    ...large.map(({ itemId, body }) => written(db, eq(items.id, itemId), { kind, body }, also)),
    ...jsons.map((json) => ownWrittenFromJson(db, kind, json, also)),
  ];
}

function writtenChunks(
  db: Database,
  scope: Readonly<SQLWrapper>,
  kind: SearchPartKind,
  body: string,
  also?: SQL,
) {
  return partChunks(kind, body).map((chunk) => written(db, scope, { kind, body: chunk }, also));
}

export function manyWritten(
  db: Database,
  scope: Readonly<SQLWrapper>,
  kind: SearchPartKind,
  bodies: ReadonlyArray<PartBody>,
  also?: SQL,
) {
  const { large, jsons } = bySize(kind, bodies);

  return [
    ...large.map(({ itemId, body }) =>
      written(
        db,
        scope,
        { kind, body },
        itemId === undefined ? also : and(also, eq(items.id, itemId)),
      ),
    ),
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
          ...(title === null ? [] : writtenChunks(db, scope, "title", title)),
        ];

  if (postText === undefined) return titled;

  return [
    ...titled,
    replacing(db, scope, PART_GROUPS.postText),
    ...(postText === null ? [] : writtenChunks(db, scope, "post-text", postText)),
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
      bodies.flatMap((body) => partChunks("comment", body)).map((body) => ({ body })),
    ),
  ];
}

export function hasDigestToIndex(): SQL {
  return sql`exists (select 1 from ${digests} where ${digestOn("current")})`;
}

export function digestPartWrites(
  db: Database,
  scope: Readonly<SQLWrapper>,
  digest: Readonly<Pick<Digest, "title" | "summary">>,
  tagNames: ReadonlyArray<string>,
): ReadonlyArray<BatchItem<"sqlite">> {
  const current = hasDigestToIndex();

  return [
    replacing(db, scope, PART_GROUPS.digest),
    ...writtenChunks(db, scope, "digest-title", digest.title, current),
    ...writtenChunks(db, scope, "summary", digest.summary, current),
    ...(tagNames.length === 0
      ? []
      : writtenChunks(db, scope, "tags", tagNames.join("\n"), not(hasAheadDigest(items.id)))),
  ];
}

export function chunkedPendingPart(
  db: Database,
  {
    id,
    itemId,
    kind,
    body,
  }: Readonly<Pick<typeof searchParts.$inferSelect, "id" | "itemId" | "kind" | "body">>,
) {
  const pending = sql`exists (select 1 from ${searchParts} where ${searchParts.id} = ${id} and ${isNull(searchParts.folded)})`;

  return [
    ...writtenChunks(db, eq(items.id, itemId), kind, body, pending),
    db.delete(searchParts).where(and(eq(searchParts.id, id), isNull(searchParts.folded))),
  ];
}

export function notePartWrites(db: Database, scope: Readonly<SQLWrapper>, body: string | null) {
  return [
    replacing(db, scope, PART_GROUPS.notes),
    ...(body === null ? [] : writtenChunks(db, scope, "note", body)),
  ] as const;
}

export function repositoryBody({
  description,
  topics,
}: Readonly<Pick<Repository, "description" | "topics">>): string {
  return `${description ?? ""}\n${topics.join("\n")}`;
}

export function repositoryPartWrites(
  db: Database,
  scope: Readonly<SQLWrapper>,
  repository: Readonly<Pick<Repository, "description" | "topics">>,
): ReadonlyArray<BatchItem<"sqlite">> {
  const body = repositoryBody(repository);

  return [
    replacing(db, scope, PART_GROUPS.repository),
    ...(body.trim() === "" ? [] : writtenChunks(db, scope, "repository", body)),
  ];
}
