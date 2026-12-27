import { utf8Length } from "../../../core/contract/encoding.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import type { DisplayedAfter } from "./highlight-places.ts";
import { anchoredOutcome, commentIdsOf } from "./highlight-publish.ts";
import type { AnchorSnapshot } from "./highlight-publish.ts";
import { shownComments, shownPostText } from "./shown-text.ts";

type Note = (heldBack: number, read: number) => void;

type Display = {
  readonly [Name in keyof DisplayedAfter]: Exclude<DisplayedAfter[Name], undefined>;
};

type Reads = Readonly<Pick<JobPorts, "db" | "files">>;

async function postDisplay(
  ports: Reads,
  snapshot: Readonly<AnchorSnapshot>,
  textMaxBytes: number,
  note: Note,
): Promise<Display> {
  const wanting = snapshot.highlights.filter(({ commentId }) => commentId === null).length;

  if (wanting === 0 || snapshot.itemId === null) return {};

  const shown = await shownPostText(ports, snapshot.itemId, textMaxBytes);

  if (shown.kind === "no-item") return {};

  if (shown.kind === "withheld") {
    note(wanting, 0);

    return {};
  }

  note(0, utf8Length(shown.text ?? ""));

  return { post: shown.text };
}

async function commentDisplay(
  { db }: Reads,
  snapshot: Readonly<AnchorSnapshot>,
  textMaxBytes: number,
  note: Note,
): Promise<Display> {
  const ids = commentIdsOf(snapshot);

  if (ids.length === 0 || snapshot.itemId === null) return {};

  const comments = await shownComments(db, snapshot.itemId, ids);
  const size = comments.reduce((sum, { body }) => sum + utf8Length(body ?? ""), 0);

  if (comments.some(({ body }) => utf8Length(body ?? "") > textMaxBytes)) {
    note(snapshot.highlights.filter(({ commentId }) => commentId !== null).length, 0);

    return {};
  }

  note(0, size);

  return { comments };
}

export async function restoredHighlightsAnchored(
  ports: Reads,
  itemId: number,
  textMaxBytes: number,
) {
  let kept = 0;
  let bytes = 0;

  const note: Note = (heldBack, read) => {
    kept += heldBack;
    bytes += read;
  };

  const { writes, precondition } = await anchoredOutcome(
    ports.db,
    { writes: [] },
    {
      itemId,
      displayed: async (snapshot) => ({
        ...(await postDisplay(ports, snapshot, textMaxBytes, note)),
        ...(await commentDisplay(ports, snapshot, textMaxBytes, note)),
      }),
    },
  );

  return { writes, holds: precondition.holds, kept, bytes };
}
