import { sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import type { Link } from "../../../core/contract/links.ts";
import { holdsCapturedPage } from "../../../core/kernel/captured-page.ts";
import type { Invalid, NotWaiting } from "../../../core/kernel/paste-outcome.ts";
import { items } from "../../../core/kernel/schema.ts";
import type { StoredThread } from "../../thread/core/stored-thread.ts";
import {
  awaitsThread,
  hasNoThread,
  holdsAtLeastStored,
  ownerOf,
  repliesOf,
} from "../../thread/core/thread-store.ts";

export interface ThreadPlace extends Link {
  readonly address: string;
  readonly addedByToken: number | null;
}

export type NeedsDelete = { readonly kind: "needs-delete" };

export type ContentPolicy = "replace" | "only-without-content";
export type ThreadPolicy = ContentPolicy | "fill";

export function withoutContent(normalizedUrl: string) {
  const { id } = ownerOf(normalizedUrl);

  return sql`not exists (select 1 from ${items} where ${items.normalizedUrl} = ${normalizedUrl} and (${items.postText} is not null or ${items.postTextKey} is not null))
    and ${hasNoThread(normalizedUrl)}
    and not ${holdsCapturedPage(id)}`;
}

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
  place: Readonly<ThreadPlace>,
  thread: Readonly<StoredThread>,
  policy: ThreadPolicy,
): Requirement | undefined {
  if (policy === "fill") return { holds: awaitsThread(place.normalizedUrl), refusal: NOT_WAITING };

  if (policy === "only-without-content") {
    return { holds: withoutContent(place.normalizedUrl), refusal: { kind: "needs-delete" } };
  }

  if (place.kind !== "x-post") return undefined;

  return {
    holds: holdsAtLeastStored(ownerOf(place.normalizedUrl).id, repliesOf(thread)),
    refusal: FEWER_REPLIES,
  };
}
