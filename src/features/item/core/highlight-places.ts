import { sql } from "drizzle-orm";

import { codePointCount } from "../../../core/contract/code-points.ts";
import { anchorIn, anchorOnceIn, selectorAt } from "../../../core/contract/highlight-anchor.ts";
import type { Anchor } from "../../../core/contract/highlight-anchor.ts";
import { projectText } from "../../../core/contract/text-projection.ts";
import { batchesOf } from "../../../core/kernel/batches.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { highlights } from "../../../core/schema/schema.ts";
import type { HighlightRow } from "../../../core/schema/schema.ts";

export interface DisplayedAfter {
  readonly post?: string | null | undefined;
  readonly formerPost?: string | undefined;
  readonly comments?: ReadonlyArray<Readonly<{ id: string; body: string | null }>> | undefined;
}

const PLACES_PER_STATEMENT = 1000;

export type Project = (commentId: string | null, markdown: string) => string;

export function memoProjection(): Project {
  const known = new Map<string | null, string>();

  return (commentId, markdown) => {
    const cached = known.get(commentId);

    if (cached !== undefined) return cached;

    const text = projectText(markdown);
    known.set(commentId, text);

    return text;
  };
}

const WITHDRAWN_HINT = 1;

function placeWithdrawn({ status, prefix, suffix, hint }: Readonly<HighlightRow>): boolean {
  return status === "gone" && prefix === "" && suffix === "" && hint > 0;
}

function anchorNear(row: Readonly<HighlightRow>, text: string): Anchor {
  return anchorIn(text, { ...row, hint: row.start ?? row.hint });
}

function postAnchor(row: Readonly<HighlightRow>, text: string, former: string | null): Anchor {
  if (placeWithdrawn(row)) return { status: "gone" };

  return former === null ? anchorNear(row, text) : anchorOnceIn(text, former, row.exact);
}

function anchorOf(
  row: Readonly<HighlightRow>,
  after: Readonly<DisplayedAfter>,
  bodies: Readonly<ReadonlyMap<string, string | null>> | undefined,
  project: Project,
  former: string | null,
): Anchor | null {
  if (row.commentId === null) {
    return after.post === undefined
      ? null
      : postAnchor(row, project(null, after.post ?? ""), former);
  }

  if (bodies === undefined) return null;

  const body = bodies.get(row.commentId);

  return body === undefined || body === null
    ? { status: "gone" }
    : anchorNear(row, project(row.commentId, body));
}

type Place = Readonly<
  Pick<HighlightRow, "id" | "status" | "start"> &
    Partial<Pick<HighlightRow, "prefix" | "suffix" | "hint">>
>;

function placeOf(row: Readonly<HighlightRow>, anchor: Anchor): Place {
  return {
    id: row.id,
    status: anchor.status,
    start: anchor.status === "attached" ? anchor.start : null,
  };
}

function placeWrites(db: Database, itemId: number, places: ReadonlyArray<Place>) {
  return batchesOf(places, PLACES_PER_STATEMENT).map((batch) =>
    db
      .update(highlights)
      .set({
        status: sql`json_extract(place.value, '$.status')`,
        start: sql`json_extract(place.value, '$.start')`,
        prefix: sql`coalesce(json_extract(place.value, '$.prefix'), ${highlights.prefix})`,
        suffix: sql`coalesce(json_extract(place.value, '$.suffix'), ${highlights.suffix})`,
        hint: sql`coalesce(json_extract(place.value, '$.hint'), ${highlights.hint})`,
      })
      .from(sql`json_each(${JSON.stringify(batch)}) as place`)
      .where(
        sql`${highlights.id} = json_extract(place.value, '$.id') and +${highlights.itemId} = ${itemId}`,
      ),
  );
}

export function anchorWrites(
  db: Database,
  itemId: number,
  {
    held,
    after,
    project,
  }: Readonly<{
    held: ReadonlyArray<Readonly<HighlightRow>>;
    after: Readonly<DisplayedAfter>;
    project: Project;
  }>,
) {
  const bodies =
    after.comments === undefined
      ? undefined
      : new Map(after.comments.toReversed().map(({ id, body }) => [id, body]));

  const former =
    after.formerPost === undefined || held.length === 0 ? null : projectText(after.formerPost);

  return placeWrites(
    db,
    itemId,
    held.flatMap((row) => {
      const anchor = anchorOf(row, after, bodies, project, former);

      return anchor === null ? [] : [placeOf(row, anchor)];
    }),
  );
}

export function reanchoredPost(
  db: Database,
  itemId: number,
  held: ReadonlyArray<Readonly<HighlightRow>>,
  projection: string,
) {
  return placeWrites(
    db,
    itemId,
    held.map(({ id, start, exact }) => {
      if (start === null) {
        return { id, status: "gone", start, prefix: "", suffix: "", hint: WITHDRAWN_HINT };
      }

      const context = selectorAt(projection, start, codePointCount(exact));

      return {
        id,
        status: "attached",
        start,
        prefix: context?.prefix ?? "",
        suffix: context?.suffix ?? "",
        hint: start,
      };
    }),
  );
}

export function reanchoredComments(
  db: Database,
  itemId: number,
  held: ReadonlyArray<Readonly<HighlightRow>>,
  comments: NonNullable<DisplayedAfter["comments"]>,
) {
  return anchorWrites(db, itemId, { held, after: { comments }, project: memoProjection() });
}
