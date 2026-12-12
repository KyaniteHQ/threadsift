import type { Digest } from "../../../core/contract/digest-schema.ts";
import { parseLink } from "../../../core/contract/links.ts";
import { fitsContentLimit } from "../../../core/contract/thread-answers.ts";
import type { ThreadAnswers } from "../../../core/contract/thread-answers.ts";
import type { Invalid, NotWaiting, TooLarge } from "../../../core/kernel/paste-outcome.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { tokenIdOf } from "../../access/core/caller.ts";
import type { Caller } from "../../access/core/caller.ts";
import { pendingDigestOfRetry } from "../../item/core/settle.ts";
import { savedItem } from "./item-save.ts";
import type { Saved } from "./item-save.ts";
import { parsedThread } from "./thread-input.ts";
import type { ThreadPolicy, NeedsDelete } from "./thread-requirements.ts";
import { publishThread } from "./thread-save.ts";
import { threadSourceOf } from "./thread-source.ts";

export type ThreadPasteResult =
  | NeedsDelete
  | Saved
  | Invalid<"content" | "fill">
  | NotWaiting
  | TooLarge<"content">;

export const FILL_NEEDS_CONTENT: Invalid<"fill"> = {
  kind: "invalid",
  field: "fill",
  reason: "a fill takes the content of a thread",
};

const FILL_IS_REDDIT_ONLY: Invalid<"fill"> = {
  kind: "invalid",
  field: "fill",
  reason: "only a Reddit thread can be filled",
};

export async function saveThread(
  ports: Ports,
  absoluteUrl: string,
  {
    digest,
    answers,
    policy,
    caller,
  }: Readonly<{
    digest: Digest | undefined;
    answers: ThreadAnswers;
    policy: ThreadPolicy;
    caller: Caller;
  }>,
): Promise<ThreadPasteResult> {
  if (!fitsContentLimit(answers)) return { kind: "too-large", field: "content" };

  const source = threadSourceOf(absoluteUrl);

  if (policy === "fill" && source.kind === "x") return FILL_IS_REDDIT_ONLY;

  const parsed = parsedThread(source, answers);

  if (parsed.kind === "refused") {
    return { kind: "invalid", field: "content", reason: parsed.reason };
  }

  const { db } = ports;

  const place = {
    ...parseLink(absoluteUrl),
    address: absoluteUrl,
    addedByToken: tokenIdOf(caller),
  };

  const published = await publishThread(db, place, parsed.thread, {
    pendingDigest:
      digest === undefined
        ? await pendingDigestOfRetry(db, place.normalizedUrl)
        : JSON.stringify(digest),
    policy,
  });

  if (published.kind !== "published") return published;

  return savedItem(ports, place.normalizedUrl, published.created);
}
