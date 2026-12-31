import { z } from "zod";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { parseJsonText } from "../../../src/core/contract/json-text.ts";
import { statusIdOf } from "../../../src/core/contract/links.ts";
import { REDDIT_BOX_ORIGIN, X_BOX_ORIGIN } from "../../../src/core/contract/official-box.ts";
import { isNoReaderNote } from "../../../src/core/contract/x-read-note.ts";
import { clamp } from "../base/clamp.ts";

const MIN_HEIGHT = 120;

export const MAX_BOX_HEIGHT = 2000;

const REDDIT_POST =
  /^https:\/\/reddit\.com\/r\/all\/(?<path>comments\/[a-z\d]+\/(?:_\/[a-z\d]+\/)?)$/u;

const COMMUNITY = /^\w+$/u;

const AnswerSchemas = {
  x: z
    .object({
      "twttr.embed": z.union([
        z.object({ method: z.literal("twttr.private.no_results") }),
        z.object({
          method: z.literal("twttr.private.resize"),
          params: z.tuple([z.object({ height: z.number() })], z.unknown()),
        }),
      ]),
    })
    .transform(({ "twttr.embed": sent }) =>
      "params" in sent ? sent.params[0].height : ("gone" as const),
    ),
  reddit: z
    .object({ type: z.literal("resize.embed"), data: z.number() })
    .transform(({ data }) => data),
} as const;

export interface OfficialPost {
  readonly source: "x" | "reddit";
  readonly src: `${typeof X_BOX_ORIGIN | typeof REDDIT_BOX_ORIGIN}/${string}`;
}

export function needsXReader(item: Readonly<Item>): boolean {
  return (
    item.kind === "x-post" &&
    item.linkOnly &&
    item.status === "ready" &&
    (item.xNote === null ? item.fetch === "not-requested" : isNoReaderNote(item.xNote))
  );
}

function redditPathOf({ normalizedUrl, community }: Readonly<Item>): `/${string}` | null {
  const path = REDDIT_POST.exec(normalizedUrl)?.groups?.["path"];

  if (path === undefined) return null;

  return `/r/${community !== null && COMMUNITY.test(community) ? community : "all"}/${path}`;
}

export function officialPostOf(item: Readonly<Item>): OfficialPost | null {
  if (item.source === "reddit") {
    const path = redditPathOf(item);

    return path === null
      ? null
      : { source: "reddit", src: `${REDDIT_BOX_ORIGIN}${path}?embed=true` };
  }

  const status = needsXReader(item) ? statusIdOf(item.normalizedUrl) : null;

  return status === null
    ? null
    : { source: "x", src: `${X_BOX_ORIGIN}/embed/Tweet.html?id=${status}&dnt=true` };
}

export function boxAddress({ src }: OfficialPost, dark: boolean): string {
  return dark ? `${src}&theme=dark` : src;
}

export function boxAnswer(source: OfficialPost["source"], data: unknown): number | "gone" | null {
  const schema = AnswerSchemas[source];
  const read = typeof data === "string" ? parseJsonText(schema, data) : schema.safeParse(data);
  const answer = read?.data ?? null;

  return typeof answer === "number" ? clamp(answer, MIN_HEIGHT, MAX_BOX_HEIGHT) : answer;
}
