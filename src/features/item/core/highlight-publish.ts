import { asc, eq, getTableColumns, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import { codePointCount } from "../../../core/contract/code-points.ts";
import { anchorIn, selectorAt } from "../../../core/contract/highlight-anchor.ts";
import type { Anchor } from "../../../core/contract/highlight-anchor.ts";
import { projectText } from "../../../core/contract/text-projection.ts";
import { batchesOf } from "../../../core/kernel/batches.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { AnchoredOutcome, SettledOutcome } from "../../../core/kernel/job-outcome.ts";
import { highlights, items } from "../../../core/kernel/schema.ts";
import type { HighlightRow } from "../../../core/kernel/schema.ts";
import { digestCoversThread } from "../../thread/core/thread-generation.ts";

export interface AnchorSnapshot {
  readonly itemId: number | null;
  readonly threaded: boolean;
  readonly highlights: ReadonlyArray<Readonly<HighlightRow>>;
}

interface DisplayedAfter {
  readonly post?: string | null | undefined;
  readonly comments?: ReadonlyArray<Readonly<{ id: string; body: string | null }>> | undefined;
}

export interface Publication {
  readonly owner: Readonly<SQLWrapper>;
  readonly displayed: (
    snapshot: Readonly<AnchorSnapshot>,
  ) => DisplayedAfter | Promise<DisplayedAfter>;
}

export function displayedBesideThread(after: Readonly<DisplayedAfter>): Publication["displayed"] {
  return ({ threaded }) => ({ post: after.post, comments: threaded ? undefined : after.comments });
}

const PLACES_PER_STATEMENT = 1000;

type Project = (commentId: string | null, markdown: string) => string;

function memoProjection(): Project {
  const known = new Map<string | null, string>();

  return (commentId, markdown) => {
    const cached = known.get(commentId);

    if (cached !== undefined) return cached;

    const text = projectText(markdown);
    known.set(commentId, text);

    return text;
  };
}

export function anchorReads(db: Database, owner: Readonly<SQLWrapper>) {
  return [
    db
      .select({
        itemId: items.id,
        threaded: sql<boolean>`${digestCoversThread(items.id)}`.mapWith(Boolean),
      })
      .from(items)
      .where(sql`${owner}`),
    db
      .select(getTableColumns(highlights))
      .from(highlights)
      .innerJoin(items, eq(items.id, highlights.itemId))
      .where(sql`${owner}`)
      .orderBy(asc(highlights.id)),
  ] as const;
}

export function snapshotOf([[item], held]: Readonly<
  [
    ReadonlyArray<Readonly<{ itemId: number; threaded: boolean }>>,
    ReadonlyArray<Readonly<HighlightRow>>,
  ]
>): AnchorSnapshot {
  return item === undefined
    ? { itemId: null, threaded: false, highlights: [] }
    : { ...item, highlights: held };
}

export async function anchorSnapshot(
  db: Database,
  owner: Readonly<SQLWrapper>,
): Promise<AnchorSnapshot> {
  return snapshotOf(await db.batch(anchorReads(db, owner)));
}

export function commentIdsOf(snapshot: Readonly<AnchorSnapshot>): Array<string> {
  return [...new Set(snapshot.highlights.flatMap(({ commentId }) => commentId ?? []))];
}

function anchorsHold(owner: Readonly<SQLWrapper>, snapshot: Readonly<AnchorSnapshot>): SQL {
  if (snapshot.itemId === null) return sql`not exists (select 1 from ${items} where ${owner})`;

  const places = JSON.stringify(
    snapshot.highlights.map(({ id, status, start }) => [id, status, start]),
  );

  return sql`exists (select 1 from ${items} where ${items.id} = ${snapshot.itemId} and ${digestCoversThread(items.id)} = ${snapshot.threaded ? 1 : 0} and (select json_group_array(json_array(id, status, start)) from (select ${highlights.id} as id, ${highlights.status} as status, ${highlights.start} as start from ${highlights} where ${highlights.itemId} = ${items.id} order by ${highlights.id})) = ${places})`;
}

function anchorOf(
  row: Readonly<HighlightRow>,
  after: Readonly<DisplayedAfter>,
  bodies: Readonly<ReadonlyMap<string, string | null>> | undefined,
  project: Project,
): Anchor | null {
  const selector = { ...row, hint: row.start ?? row.hint };

  if (row.commentId === null) {
    return after.post === undefined ? null : anchorIn(project(null, after.post ?? ""), selector);
  }

  if (bodies === undefined) return null;

  const body = bodies.get(row.commentId);

  return body === undefined || body === null
    ? { status: "gone" }
    : anchorIn(project(row.commentId, body), selector);
}

interface Place {
  readonly id: number;
  readonly status: Anchor["status"];
  readonly start: number | null;
  readonly prefix?: string | undefined;
  readonly suffix?: string | undefined;
}

function placeOf(row: Readonly<HighlightRow>, anchor: Anchor): Place {
  return {
    id: row.id,
    status: anchor.status,
    start: anchor.status === "attached" ? anchor.start : null,
  };
}

function placeWrites(db: Database, places: ReadonlyArray<Place>) {
  return batchesOf(places, PLACES_PER_STATEMENT).map((batch) =>
    db
      .update(highlights)
      .set({
        status: sql`json_extract(place.value, '$.status')`,
        start: sql`json_extract(place.value, '$.start')`,
        prefix: sql`coalesce(json_extract(place.value, '$.prefix'), ${highlights.prefix})`,
        suffix: sql`coalesce(json_extract(place.value, '$.suffix'), ${highlights.suffix})`,
      })
      .from(sql`json_each(${JSON.stringify(batch)}) as place`)
      .where(sql`${highlights.id} = json_extract(place.value, '$.id')`),
  );
}

function anchorWrites(
  db: Database,
  snapshot: Readonly<AnchorSnapshot>,
  after: Readonly<DisplayedAfter>,
  project: Project,
) {
  const bodies =
    after.comments === undefined
      ? undefined
      : new Map(after.comments.toReversed().map(({ id, body }) => [id, body]));

  return placeWrites(
    db,
    snapshot.highlights.flatMap((row) => {
      const anchor = anchorOf(row, after, bodies, project);

      return anchor === null ? [] : [placeOf(row, anchor)];
    }),
  );
}

export function reanchoredPost(
  db: Database,
  held: ReadonlyArray<Readonly<HighlightRow>>,
  projection: string,
) {
  return placeWrites(
    db,
    held.map((row) => {
      const place = placeOf(
        row,
        row.start === null ? anchorIn(projection, row) : { status: "attached", start: row.start },
      );
      const context =
        place.start === null
          ? null
          : selectorAt(projection, place.start, codePointCount(row.exact));

      return { ...place, prefix: context?.prefix, suffix: context?.suffix };
    }),
  );
}

export function reanchoredComments(
  db: Database,
  held: ReadonlyArray<Readonly<HighlightRow>>,
  comments: NonNullable<DisplayedAfter["comments"]>,
) {
  return anchorWrites(
    db,
    { itemId: null, threaded: false, highlights: held },
    { comments },
    memoProjection(),
  );
}

async function anchoredAttempt(
  db: Database,
  outcome: SettledOutcome,
  publication: Readonly<Publication>,
  snapshot: Readonly<AnchorSnapshot>,
  project: Project,
): Promise<AnchoredOutcome> {
  const after = await publication.displayed(snapshot);

  return {
    ...outcome,
    writes: [...outcome.writes, ...anchorWrites(db, snapshot, after, project)],
    precondition: {
      holds: anchorsHold(publication.owner, snapshot),
      rebuild: async () =>
        anchoredAttempt(
          db,
          outcome,
          publication,
          await anchorSnapshot(db, publication.owner),
          project,
        ),
    },
  };
}

export async function anchoredOutcome(
  db: Database,
  outcome: SettledOutcome,
  publication: Readonly<Publication>,
  taken?: Readonly<AnchorSnapshot>,
): Promise<AnchoredOutcome> {
  const snapshot = taken ?? (await anchorSnapshot(db, publication.owner));

  return anchoredAttempt(db, outcome, publication, snapshot, memoProjection());
}
