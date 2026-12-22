import assert from "node:assert/strict";
import { existsSync, mkdtempDisposableSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { inspect } from "node:util";

import { z } from "zod";

import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import type { Instance, Json } from "./instance.ts";
import { silent } from "./loopback-server.ts";
import { nextSweep } from "./weekly-claim-fixtures.ts";

export const SETTLE_DEADLINE_MS = 20_000;

const POLL_MS = 25;

const EXPIRED = Symbol("expired");

export const REFUSED_ADDRESS = "http://127.0.0.1:9/v1";

const SENTENCE =
  "Copying the database file while the writer is busy can tear a page, so take the copy with the online backup command instead.";

export const REDDIT_THREAD = [
  {
    kind: "Listing",
    data: {
      children: [
        {
          kind: "t3",
          data: {
            id: "q1",
            title: "A thread",
            author: "asker",
            subreddit: "science",
            selftext: "Nothing to see.",
            created_utc: 1_700_000_000,
            num_comments: 1,
          },
        },
      ],
    },
  },
  {
    kind: "Listing",
    data: {
      children: [
        {
          kind: "t1",
          data: {
            id: "c1",
            author: "someone",
            body: "A quasar decoder remark that explains the lattice trick in detail.",
            parent_id: "t3_q1",
            score: 5,
            created_utc: 1_700_000_100,
            replies: "",
          },
        },
      ],
    },
  },
];

interface Fixture {
  readonly title: string;
  readonly topic?: string;
  readonly tags?: ReadonlyArray<string>;
  readonly summary?: string;
  readonly pageTitle?: string;
  readonly postText?: string;
  readonly content?: Json;
  readonly noDigest?: boolean;
  readonly unsettled?: boolean;
  readonly kept?: ReadonlyArray<string>;
  readonly url?: string;
}

const ListedSchema = z.object({
  items: z.array(
    z.object({
      id: z.number(),
      summary: z.unknown(),
      tags: z.unknown(),
      commentCount: z.unknown(),
    }),
  ),
});

export function itemsListed(instance: Instance, query: string) {
  return instance.read("GET", `/api/items${query}`, ListedSchema);
}

export function unrevised<Shown extends { readonly revision: number }>(
  items: ReadonlyArray<Shown>,
) {
  return items.map(({ revision: _revision, ...shown }) => shown);
}

export function openDigestJobs(instance: Instance, itemId: number): number {
  return instance.database.rowCount(
    "jobs",
    "item_id = ? and kind = 'digest' and state <> 'done'",
    itemId,
  );
}

export async function saveProvider(instance: Instance): Promise<void> {
  const saved = await instance.send("PUT", "/api/settings/ai", {
    provider: "openai-compatible",
    baseUrl: REFUSED_ADDRESS,
    model: "offline",
    key: "not-used",
  });

  assert.equal(saved.status, 200);
}

export async function saveHeldProvider({
  instance,
  held,
}: Readonly<{ instance: Instance; held: AsyncDisposableStack }>): Promise<void> {
  const provider = await silent();

  held.defer(() => provider.stop());

  const saved = await instance.send("PUT", "/api/settings/ai", {
    provider: "openai-compatible",
    baseUrl: `${provider.url}/v1`,
    model: "offline",
    key: "not-used",
  });

  assert.equal(saved.status, 200);
}

const LAST_STATE = { depth: 3, maxArrayLength: 10, maxStringLength: 200, breakLength: Infinity };

export function until<Value, Done extends Value>(
  what: string,
  read: () => Value | Promise<Value>,
  isDone: (value: Value) => value is Done,
  deadlineMs?: number,
): Promise<Done>;
export function until<Value>(
  what: string,
  read: () => Value | Promise<Value>,
  isDone: (value: Value) => boolean,
  deadlineMs?: number,
): Promise<Value>;
export async function until<Value>(
  what: string,
  read: () => Value | Promise<Value>,
  isDone: (value: Value) => boolean,
  deadlineMs = SETTLE_DEADLINE_MS,
): Promise<Value> {
  let over = false;
  let last: { readonly value: Value } | null = null;

  const unmet = () =>
    `${what} did not happen before the deadline; the last state was ${last === null ? "never read" : inspect(last.value, LAST_STATE)}`;

  let timer: NodeJS.Timeout | undefined;

  const expired = new Promise<typeof EXPIRED>((resolve) => {
    timer = setTimeout(() => {
      over = true;
      resolve(EXPIRED);
    }, deadlineMs);
  });

  try {
    for (;;) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- Each read waits for the previous poll to end.
      const value = await Promise.race([read(), expired]);

      if (value === EXPIRED) assert.fail(unmet());

      last = { value };

      if (isDone(value)) return value;

      if (over) assert.fail(unmet());

      // oxlint-disable-next-line eslint/no-await-in-loop -- Each read waits for the previous poll to end.
      await delay(POLL_MS);
    }
  } finally {
    clearTimeout(timer);
  }
}

export function inOrder<Item>(
  items: ReadonlyArray<Item>,
  step: (item: Item) => Promise<void>,
): Promise<void> {
  return items.reduce<Promise<void>>(
    (done, item) => done.then(() => step(item)),
    Promise.resolve(),
  );
}

export async function pasteInOrder(
  instance: Instance,
  fixtures: ReadonlyArray<readonly [string, Fixture]>,
): Promise<Array<number>> {
  const ids: Array<number> = [];

  await inOrder(fixtures, async ([slug, fixture]) => {
    ids.push(await paste(instance, slug, fixture));
  });

  return ids;
}

export async function paste(instance: Instance, slug: string, fixture: Fixture): Promise<number> {
  const filler = Array.from({ length: 6 }, () => SENTENCE).join("\n\n");

  const page = {
    markdown: fixture.postText === undefined ? filler : `${fixture.postText}\n\n${filler}`,
    title: fixture.pageTitle ?? "A page",
  };

  const digest = {
    title: fixture.title,
    topic: fixture.topic ?? "Reading",
    tags: fixture.tags ?? [],
    summary: fixture.summary ?? "A short summary.",
    keyPoints: ["One point"],
    keptComments: fixture.kept ?? [],
  };

  const url = fixture.url ?? `https://example.com/related/${slug}`;
  const supplied = fixture.content === undefined ? { page } : { content: fixture.content };
  const request = fixture.noDigest === true ? { url, ...supplied } : { url, ...supplied, digest };

  const { item } = await instance.read("POST", "/api/items", SavedItemResponseSchema, request);

  if (fixture.unsettled !== true) await instance.settledItem(item.id);
  if (fixture.noDigest !== true) {
    await until(
      `Item ${String(item.id)} has a Digest`,
      async () => (await instance.detail(item.id)).digest,
      (stored) => stored !== null,
    );
  }

  return item.id;
}

export async function folderMirror(instance: Instance) {
  using cleanup = new DisposableStack();
  const folder = cleanup.use(mkdtempDisposableSync(join(tmpdir(), "threadsift-vault-")));
  const saved = await instance.send("PUT", "/api/settings/obsidian", {
    mode: "folder",
    folder: folder.path,
  });

  assert.equal(saved.status, 200, saved.body);

  const topics = join(folder.path, "Threadsift", "topics");
  const topicPages = async () => {
    await nextSweep(instance);

    return existsSync(topics)
      ? readdirSync(topics)
          .map((name) => readFileSync(join(topics, name), "utf8"))
          .join("\n")
      : "";
  };
  const held = cleanup.move();

  return {
    async storedBytes(key: string) {
      const path = join(folder.path, "Threadsift", key);
      await until(
        "the restored picture reaches the Vault",
        async () => {
          await nextSweep(instance);
          return existsSync(path);
        },
        Boolean,
      );
      return new Uint8Array(readFileSync(path));
    },
    topicPagesListing: (title: string, listed: boolean) =>
      until(
        `the Topic pages ${listed ? "list" : "leave out"} ${title}`,
        topicPages,
        (pages) => pages !== "" && pages.includes(title) === listed,
      ),
    [Symbol.dispose]: () => {
      held.dispose();
    },
  };
}
