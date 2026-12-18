import { sql } from "drizzle-orm";
import { z } from "zod";

import { refusedAi } from "../src/core/contract/ai-contract.ts";
import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { DAY_MS, MINUTE_MS } from "../src/core/contract/time-units.ts";
import { refusalOutcome } from "../src/core/kernel/guarded-outcome.ts";
import type { ClaimedItemJob } from "../src/core/kernel/job-outcome.ts";
import type { Instance, Json } from "./instance.ts";
import { redditAddressOf, listing, postListing } from "./reader-thread-fixtures.ts";

export const DIGEST = {
  title: "A linked page",
  topic: "Links",
  tags: ["links"],
  summary: "What the post links to.\nWhy it matters.",
  keyPoints: ["The post links to a page"],
};

const COOLDOWN_MS = 30 * MINUTE_MS;

export const LINKED = "https://github.com/threadsift-test/linked-repository";

export interface PostFields {
  readonly selftext?: string;
  readonly url?: Json;
}

export function postOf(id: string, { selftext = "", url }: PostFields): Json {
  const fields = { selftext, num_comments: 1 };

  return postListing(id, url === undefined ? fields : { ...fields, url });
}

export function commentsOf(postId: string): Json {
  return listing([
    {
      kind: "t1",
      data: {
        id: "c1",
        author: "replier",
        body: "The page behind the link settles it for good.",
        parent_id: `t3_${postId}`,
        score: 4,
        created_utc: 1_700_000_100,
        replies: "",
      },
    },
  ]);
}

export function hopThreadOf(id: string, fields: PostFields): string {
  return JSON.stringify([postOf(id, fields), commentsOf(id)]);
}

export function withoutComments(id: string, fields: PostFields): string {
  return JSON.stringify([postOf(id, fields), listing([])]);
}

export function toolsOf(instance: Instance) {
  const paste = (url: string, content: string, digest: Json = null) => {
    const body = digest === null ? { url, content } : { url, content, digest };

    return instance.read("POST", "/api/items", SavedItemResponseSchema, body);
  };

  const candidates = (itemId: number) =>
    instance.database.rows(
      z.object({ generation: z.number(), linked_url: z.string().nullable() }),
      "select generation, linked_url from threads where item_id = ? order by generation",
      itemId,
    );

  const stored = async (id: string, fields: PostFields) => {
    const { item } = await paste(redditAddressOf(id), hopThreadOf(id, fields));

    return candidates(item.id).at(-1)?.linked_url;
  };

  const digestJobs = (itemId: number) =>
    instance.database.rows(
      z.object({ state: z.string(), attempts: z.number() }),
      "select state, attempts from jobs where item_id = ? and kind = 'digest'",
      itemId,
    );

  const aiTasks = (itemId: number) =>
    instance.database.rows(
      z.object({ executor: z.string() }),
      "select executor from ai_tasks where item_id = ?",
      itemId,
    );

  const digestTasks = (itemId: number) =>
    instance.database.rows(
      z.object({ executor: z.string() }),
      "select executor from ai_tasks where item_id = ? and kind = 'digest'",
      itemId,
    );

  const pendingDigests = (itemId: number) =>
    instance.database.rows(
      z.object({ pending: z.number() }),
      "select pending_digest is not null as pending from items where id = ?",
      itemId,
    );

  const askForDigest = async (itemId: number) => {
    await instance.send("POST", `/api/items/${String(itemId)}/digest`);

    return instance.settledItem(itemId);
  };

  return {
    paste,
    stored,
    candidates,
    digestJobs,
    aiTasks,
    digestTasks,
    pendingDigests,
    askForDigest,
  };
}

export async function warningsDuring<Value>(
  run: (seen: ReadonlyArray<string>) => Promise<Value>,
): Promise<{ readonly warnings: ReadonlyArray<string>; readonly value: Value }> {
  const warnings: Array<string> = [];
  const warn = console.warn;

  console.warn = (line: string) => {
    warnings.push(line);
  };

  try {
    return { warnings, value: await run(warnings) };
  } finally {
    console.warn = warn;
  }
}

export const hopLines = (warnings: ReadonlyArray<string>) =>
  warnings.filter((line) => line.includes('"digest-hop"'));

export function seedGithubCooldown(instance: Instance): void {
  instance.database.exec(
    "insert into github_cooldown (id, until) values (1, ?)",
    Date.now() + COOLDOWN_MS,
  );
}

export const hopResults = (warnings: ReadonlyArray<string>) =>
  hopLines(warnings).map((line) => z.object({ result: z.string() }).parse(JSON.parse(line)).result);

export function retryAfterDeferral(instance: Instance, job: Readonly<ClaimedItemJob>) {
  return refusalOutcome(instance.core.db, job, {
    result: { ...refusedAi("provider-busy", 429), retryAt: Date.now() + DAY_MS, taskId: null },
    current: sql`1`,
    label: "digest",
  });
}
