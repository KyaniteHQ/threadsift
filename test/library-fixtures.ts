import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { inspect } from "node:util";

import { AiSettingsViewSchema } from "../src/core/contract/ai-settings-contract.ts";
import type { SuppliedDigest } from "../src/core/contract/digest-schema.ts";
import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { atClock } from "./clock-fixtures.ts";
import type { Instance, Json } from "./instance.ts";
import { reply, thread } from "./x-thread-fixtures.ts";

export const SETTLE_DEADLINE_MS = 20_000;

const SLOWEST_POLL_MS = 25;

const EXPIRED = Symbol("expired");

export const NO_AI_ADDRESS = "http://127.0.0.1:9";

const SENTENCE =
  "Copying the database file while the writer is busy can tear a page, so take the copy with the online backup command instead.";

const SAVED_POST = "1000000000000003000";

export const SAVED_REPLY = "1000000000000003001";

export const SAVED_THREAD = {
  url: `https://x.com/asker/status/${SAVED_POST}`,
  content: JSON.stringify(
    thread(
      [
        reply(BigInt(SAVED_REPLY), SAVED_POST, {
          author: "replier",
          text: "A quasar decoder remark that explains the lattice trick in detail.",
        }),
      ],
      { id: SAVED_POST, author: "asker", text: "Nothing to see." },
    ),
  ),
};

interface Fixture
  extends
    Readonly<Pick<SuppliedDigest, "title">>,
    Readonly<Partial<Pick<SuppliedDigest, "topic" | "tags" | "keyPoints">>> {
  readonly pageTitle?: string;
  readonly postText?: string;
  readonly content?: Json;
  readonly noDigest?: boolean;
  readonly unsettled?: boolean;
  readonly kept?: NonNullable<SuppliedDigest["keptComments"]>;
  readonly url?: string;
}

export function unrevised<Shown extends { readonly revision: number }>(
  items: ReadonlyArray<Shown>,
) {
  return items.map(({ revision: _revision, ...shown }) => shown);
}

export async function saveProvider(instance: Instance): Promise<void> {
  await instance.read("PUT", "/api/settings/ai", AiSettingsViewSchema, {
    provider: "claude-code",
    choice: "cli-defaults",
  });
}

export async function deleteItem(instance: Instance, id: number): Promise<void> {
  assert.equal((await instance.send("DELETE", `/api/v1/items/${String(id)}`)).status, 204);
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
  let pollMs = 1;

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
      const value = await Promise.race([read(), expired]);

      if (value === EXPIRED) assert.fail(unmet());

      last = { value };

      if (isDone(value)) return value;

      if (over) assert.fail(unmet());

      await delay(pollMs);
      pollMs = Math.min(pollMs * 2, SLOWEST_POLL_MS);
    }
  } finally {
    clearTimeout(timer);
  }
}

export const jobLoopIdle = (instance: Instance) =>
  until(
    "no job is left that the job loop could run now",
    () =>
      instance.database.rowCount(
        "jobs",
        `state = 'running' or (state = 'queued' and next_attempt_at <= ${String(Date.now())})`,
      ),
    (due) => due === 0,
  );

export const tickedAt = (instance: Instance, now: number) =>
  atClock(
    () => now,
    async () => {
      await instance.tick();
      await jobLoopIdle(instance);
    },
  );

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
    keyPoints: fixture.keyPoints ?? ["One point"],
    keptComments: fixture.kept ?? [],
  };

  const url = fixture.url ?? `https://example.com/related/${slug}`;
  const supplied = fixture.content === undefined ? { page } : { content: fixture.content };
  const request = fixture.noDigest === true ? { url, ...supplied } : { url, ...supplied, digest };

  const { item } = await instance.read("POST", "/api/v1/items", SavedItemResponseSchema, request);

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
