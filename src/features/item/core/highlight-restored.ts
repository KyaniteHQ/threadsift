import { and, eq, exists, isNull, sql } from "drizzle-orm";

import { utf8Length } from "../../../core/contract/encoding.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { highlights } from "../../../core/schema/schema.ts";
import type { DisplayedAfter } from "./highlight-places.ts";
import { anchorReads, anchoredOutcome, commentIdsOf, snapshotOf } from "./highlight-publish.ts";
import type { AnchorSnapshot } from "./highlight-publish.ts";
import { shownComments, shownPostRead, shownPostText } from "./shown-text.ts";
import type { ShownPost } from "./shown-text.ts";

type Note = (read: number) => void;

type Reads = Readonly<Pick<JobPorts, "db" | "files">>;

async function postDisplay(
  ports: Reads,
  snapshot: Readonly<AnchorSnapshot>,
  textMaxBytes: number,
  note: Note,
  taken?: ShownPost,
): Promise<DisplayedAfter> {
  const wanted = snapshot.highlights.some(({ commentId }) => commentId === null);

  if (!wanted || snapshot.itemId === null) return {};

  const shown = await shownPostText(ports, snapshot.itemId, textMaxBytes, taken);

  if (shown.kind !== "text") return {};

  note(utf8Length(shown.text));

  return { post: shown.text };
}

async function commentDisplay(
  { db }: Reads,
  snapshot: Readonly<AnchorSnapshot>,
  textMaxBytes: number,
  note: Note,
): Promise<DisplayedAfter> {
  const ids = commentIdsOf(snapshot);

  if (ids.length === 0 || snapshot.itemId === null) return {};

  const comments = await shownComments(db, snapshot.itemId, ids);
  const size = comments.reduce((sum, { body }) => sum + utf8Length(body ?? ""), 0);

  if (comments.some(({ body }) => utf8Length(body ?? "") > textMaxBytes)) return {};

  note(size);

  return { comments };
}

async function readAnchors(ports: Reads, itemId: number, textMaxBytes: number, note: Note) {
  const { db } = ports;
  const onPost = db
    .select({ one: sql`1` })
    .from(highlights)
    .where(and(eq(highlights.itemId, itemId), isNull(highlights.commentId)));
  const [[post], ...reads] = await db.batch([
    shownPostRead(db, itemId, exists(onPost)),
    ...anchorReads(db, itemId),
  ]);
  const taken = snapshotOf(reads);

  return { taken, post: await postDisplay(ports, taken, textMaxBytes, note, post) };
}

export async function restoredHighlightsAnchored(
  ports: Reads,
  itemId: number,
  textMaxBytes: number,
) {
  let bytes = 0;

  const note: Note = (read) => {
    bytes += read;
  };

  const { taken, post } = await readAnchors(ports, itemId, textMaxBytes, note);
  const { writes, precondition } = await anchoredOutcome(
    ports.db,
    { writes: [] },
    {
      itemId,
      displayed: async (snapshot) => ({
        ...(snapshot === taken ? post : await postDisplay(ports, snapshot, textMaxBytes, note)),
        ...(await commentDisplay(ports, snapshot, textMaxBytes, note)),
      }),
    },
    taken,
  );

  return { writes, holds: precondition.holds, bytes };
}
