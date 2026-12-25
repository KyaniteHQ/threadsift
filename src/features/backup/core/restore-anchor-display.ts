import { utf8Length } from "../../../core/contract/encoding.ts";
import { RESTORE_ANCHOR_BYTES } from "../../../core/contract/restore-contract.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { commentIdsOf } from "../../item/core/highlight-publish.ts";
import type { AnchorSnapshot } from "../../item/core/highlight-publish.ts";
import { shownComments, shownPostText } from "../../item/core/shown-text.ts";

export type Note = (kept: number, read: number) => void;

type Display = Readonly<{
  post?: string | null;
  comments?: ReadonlyArray<Readonly<{ id: string; body: string | null }>>;
}>;

export async function postDisplay(
  ports: Readonly<Pick<JobPorts, "db" | "files">>,
  snapshot: Readonly<AnchorSnapshot>,
  note: Note,
): Promise<Display> {
  const wanting = snapshot.highlights.filter(({ commentId }) => commentId === null).length;

  if (wanting === 0 || snapshot.itemId === null) return {};

  const shown = await shownPostText(ports, snapshot.itemId, RESTORE_ANCHOR_BYTES);

  if (shown.kind === "no-item") return {};

  if (shown.kind === "withheld") {
    note(wanting, 0);

    return {};
  }

  note(0, utf8Length(shown.text ?? ""));

  return { post: shown.text };
}

export async function commentDisplay(
  { db }: Readonly<Pick<JobPorts, "db">>,
  snapshot: Readonly<AnchorSnapshot>,
  note: Note,
): Promise<Display> {
  const ids = commentIdsOf(snapshot);

  if (ids.length === 0 || snapshot.itemId === null) return {};

  const comments = await shownComments(db, snapshot.itemId, ids);
  const size = comments.reduce((sum, { body }) => sum + utf8Length(body ?? ""), 0);

  if (comments.some(({ body }) => utf8Length(body ?? "") > RESTORE_ANCHOR_BYTES)) {
    note(snapshot.highlights.filter(({ commentId }) => commentId !== null).length, 0);

    return {};
  }

  note(0, size);

  return { comments };
}
