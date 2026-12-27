import type { Digest } from "../../../core/contract/digest-schema.ts";
import { parseLink, redditRefOf, statusIdOf } from "../../../core/contract/links.ts";
import type { RedditRef } from "../../../core/contract/links.ts";
import { fitsContentLimit } from "../../../core/contract/thread-answers.ts";
import type { ThreadAnswers } from "../../../core/contract/thread-answers.ts";
import { suppliedChangeOf } from "../../../core/digest-state/supplied-digest.ts";
import type { SuppliedChange } from "../../../core/digest-state/supplied-digest.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { tokenIdOf } from "../../access/core/caller.ts";
import type { Caller } from "../../access/core/caller.ts";
import { threadSupplied } from "../../item/core/supplied-publish.ts";
import type { SuppliedPlace, SuppliedThread } from "../../item/core/supplied-publish.ts";
import { parseRedditThread } from "../../reddit/core/reddit-json.ts";
import type { StoredParse, StoredThread } from "../../source/core/stored-thread.ts";
import { parseXThread } from "../../x/core/x-thread.ts";
import type { Saved } from "./item-queue.ts";
import { savedItem } from "./item-save.ts";
import type { Invalid, NotWaiting, TooLarge } from "./paste-outcome.ts";
import { requirementOf } from "./thread-requirements.ts";
import type { ThreadPolicy, NeedsDelete, Refusal } from "./thread-requirements.ts";

type ThreadSource =
  | { readonly kind: "reddit"; readonly ref: RedditRef }
  | { readonly kind: "x"; readonly statusId: string }
  | { readonly kind: "none" };

function threadSourceOf(absoluteUrl: string): ThreadSource {
  const ref = redditRefOf(absoluteUrl);

  if (ref !== null) return { kind: "reddit", ref };

  const statusId = statusIdOf(absoluteUrl);

  return statusId === null ? { kind: "none" } : { kind: "x", statusId };
}

const NOT_A_THREAD_LINK = "only a Reddit post or comment link or an X post link takes content";

const ONE_X_TEXT = "an X post takes one JSON text of the post and its replies";

function refused(reason: string): StoredParse {
  return { kind: "refused", reason };
}

function parsedThread(source: Readonly<ThreadSource>, answers: ThreadAnswers): StoredParse {
  switch (source.kind) {
    case "reddit": {
      return parseRedditThread(answers, source.ref);
    }

    case "none": {
      return refused(NOT_A_THREAD_LINK);
    }

    case "x": {
      const [answer, ...later] = answers;

      return later.length === 0 ? parseXThread(answer, source.statusId) : refused(ONE_X_TEXT);
    }

    default: {
      return source satisfies never;
    }
  }
}

type Published = Extract<SuppliedThread, { kind: "published" }> | Refusal;

async function publishThread(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  place: Readonly<SuppliedPlace>,
  thread: Readonly<StoredThread>,
  {
    supplied,
    policy,
  }: Readonly<{
    supplied: SuppliedChange;
    policy: ThreadPolicy;
  }>,
): Promise<Published> {
  const requirement = requirementOf(place, thread, policy);
  const published = await threadSupplied(ports, place, thread, {
    supplied,
    requires: requirement?.holds,
  });

  if (published.kind === "published") return published;

  if (requirement === undefined) throw new Error("A thread was refused without a requirement");

  return requirement.refusal;
}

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

  const place = {
    ...parseLink(absoluteUrl),
    address: absoluteUrl,
    addedByToken: tokenIdOf(caller),
  };

  const published = await publishThread(ports, place, parsed.thread, {
    supplied: suppliedChangeOf(digest),
    policy,
  });

  if (published.kind !== "published") return published;

  return savedItem(ports, place.normalizedUrl, published.created);
}
