import type { SuppliedDigest } from "../../../core/contract/digest-schema.ts";
import { isLongerThan } from "../../../core/contract/encoding.ts";
import { THREAD_CONTENT_BYTES } from "../../../core/contract/limits.ts";
import { parseLink, statusIdOf } from "../../../core/contract/links.ts";
import { suppliedChangeOf } from "../../../core/digest-state/supplied-digest.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { tokenIdOf } from "../../access/core/caller.ts";
import type { Caller } from "../../access/core/caller.ts";
import { threadSupplied } from "../../item/core/supplied-publish.ts";
import { parseXThread } from "../../x/core/x-thread.ts";
import type { Saved } from "./item-queue.ts";
import { savedItem } from "./item-save.ts";
import type { Invalid, TooLarge } from "./paste-outcome.ts";
import { requirementOf } from "./thread-requirements.ts";
import type { ContentPolicy, NeedsDelete } from "./thread-requirements.ts";

const NOT_A_THREAD_LINK = "only an X post link takes content";

export type ThreadPasteResult = NeedsDelete | Saved | Invalid<"content"> | TooLarge<"content">;

function refused(reason: string): Invalid<"content"> {
  return { kind: "invalid", field: "content", reason };
}

export async function saveThread(
  ports: Ports,
  absoluteUrl: string,
  {
    digest,
    content,
    policy,
    caller,
  }: Readonly<{
    digest: SuppliedDigest | undefined;
    content: string;
    policy: ContentPolicy;
    caller: Caller;
  }>,
): Promise<ThreadPasteResult> {
  if (isLongerThan(content, THREAD_CONTENT_BYTES)) return { kind: "too-large", field: "content" };

  const statusId = statusIdOf(absoluteUrl);

  if (statusId === null) return refused(NOT_A_THREAD_LINK);

  const parsed = parseXThread(content, statusId);

  if (parsed.kind === "refused") return refused(parsed.reason);

  const place = {
    ...parseLink(absoluteUrl),
    address: absoluteUrl,
    addedByToken: tokenIdOf(caller),
  };
  const requirement = requirementOf(place, parsed.thread, policy);
  const published = await threadSupplied(ports, place, parsed.thread, {
    supplied: suppliedChangeOf(digest),
    requires: requirement.holds,
  });

  if (published.kind === "refused") return requirement.refusal;

  return savedItem(ports, place.normalizedUrl, published.created);
}
