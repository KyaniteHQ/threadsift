import { z } from "zod";

import { collapsed } from "../../../core/contract/format.ts";
import { guardedFetch } from "../../../core/kernel/fetch-guard.ts";
import { SMALL_POLICY } from "../../../core/kernel/fetch-policies.ts";
import type { Network } from "../../../core/kernel/network.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";
import { fetchedOf } from "../../source/core/details.ts";
import type { Concluded } from "../../source/core/details.ts";

const SUBREDDIT_LINK = /^https:\/\/www\.reddit\.com\/r\/(?<name>[^/?#]+)\//u;

const DELETED_ACCOUNT = "[account deleted]";

const DELETED_POST = "[deleted by user]";

const OembedSchema = z.object({
  title: z.string(),
  author_name: z.string().optional(),
  html: z.string().optional(),
});

async function subredditOf(html: string): Promise<string | null> {
  const { parseHTML } = await import("linkedom");
  const { document } = parseHTML(html);

  for (const anchor of document.querySelectorAll("a[href]")) {
    const name = SUBREDDIT_LINK.exec(anchor.getAttribute("href") ?? "")?.groups?.["name"];

    if (name !== undefined) {
      return name;
    }
  }

  return null;
}

async function detailsOfOembed(text: string): Promise<Concluded> {
  const answer = parsedJson(OembedSchema, text);

  if (answer === null) {
    return { status: "unreadable" };
  }

  const title = collapsed(answer.title);

  if (title === "" || title === DELETED_POST) {
    return { status: "no-title" };
  }

  return {
    status: "ok",
    found: {
      title,
      author: answer.author_name === DELETED_ACCOUNT ? null : (answer.author_name ?? null),
      community: await subredditOf(answer.html ?? ""),
      content: null,
    },
  };
}

export function redditEmbedAddress(normalizedUrl: string): string {
  return `https://www.reddit.com/oembed?url=${encodeURIComponent(normalizedUrl)}`;
}

export async function fetchedOfOembed(
  network: Network,
  normalizedUrl: string,
  deadline: AbortSignal,
): Promise<Concluded> {
  const outcome = await guardedFetch(
    network,
    redditEmbedAddress(normalizedUrl),
    SMALL_POLICY,
    deadline,
  );

  return fetchedOf(outcome, ({ text }) => detailsOfOembed(text), "unreadable");
}
