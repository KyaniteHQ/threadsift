import type { SQLWrapper } from "drizzle-orm";

import { holdsNoContent } from "../../item/core/address-conditions.ts";
import { holdsAtLeastRepliesStoredAt } from "../../item/core/stored-x-replies.ts";
import type { SuppliedPlace } from "../../item/core/supplied-publish.ts";
import type { StoredThread } from "../../source/core/stored-thread.ts";
import type { Invalid } from "./paste-outcome.ts";

export type NeedsDelete = { readonly kind: "needs-delete" };

export type ContentPolicy = "replace" | "only-without-content";

export type Refusal = NeedsDelete | Invalid<"content">;

interface Requirement {
  readonly holds: Readonly<SQLWrapper>;
  readonly refusal: Refusal;
}

const FEWER_REPLIES: Invalid<"content"> = {
  kind: "invalid",
  field: "content",
  reason: "the thread has fewer replies than the saved one, so the saved one was kept",
};

export function requirementOf(
  place: Readonly<SuppliedPlace>,
  thread: Readonly<StoredThread>,
  policy: ContentPolicy,
): Requirement {
  if (policy === "only-without-content") {
    return { holds: holdsNoContent(place.normalizedUrl), refusal: { kind: "needs-delete" } };
  }

  return {
    holds: holdsAtLeastRepliesStoredAt(place.normalizedUrl, thread),
    refusal: FEWER_REPLIES,
  };
}
