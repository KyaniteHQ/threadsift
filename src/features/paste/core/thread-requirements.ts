import type { SQLWrapper } from "drizzle-orm";

import { awaitsThread, holdsNoContent } from "../../item/core/address-conditions.ts";
import { holdsAtLeastRepliesStoredAt } from "../../item/core/stored-x-replies.ts";
import type { SuppliedPlace } from "../../item/core/supplied-publish.ts";
import type { StoredThread } from "../../source/core/stored-thread.ts";
import type { Invalid, NotWaiting } from "./paste-outcome.ts";

export type NeedsDelete = { readonly kind: "needs-delete" };

export type ContentPolicy = "replace" | "only-without-content";
export type ThreadPolicy = ContentPolicy | "fill";

export type Refusal = NeedsDelete | NotWaiting | Invalid<"content">;

export interface Requirement {
  readonly holds: Readonly<SQLWrapper>;
  readonly refusal: Refusal;
}

const NOT_WAITING: NotWaiting = { kind: "not-waiting" };

const FEWER_REPLIES: Invalid<"content"> = {
  kind: "invalid",
  field: "content",
  reason: "the thread has fewer replies than the saved one, so the saved one was kept",
};

export function requirementOf(
  place: Readonly<SuppliedPlace>,
  thread: Readonly<StoredThread>,
  policy: ThreadPolicy,
): Requirement | undefined {
  if (policy === "fill") return { holds: awaitsThread(place.normalizedUrl), refusal: NOT_WAITING };

  if (policy === "only-without-content") {
    return { holds: holdsNoContent(place.normalizedUrl), refusal: { kind: "needs-delete" } };
  }

  if (place.kind !== "x-post" || thread.source !== "x") return undefined;

  return {
    holds: holdsAtLeastRepliesStoredAt(place.normalizedUrl, thread),
    refusal: FEWER_REPLIES,
  };
}
