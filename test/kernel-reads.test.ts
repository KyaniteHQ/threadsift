import assert from "node:assert/strict";

import { describe, it, vi } from "vitest";

import { parseLink } from "../src/core/contract/links.ts";
import { HOP_DEADLINE_MS } from "../src/core/contract/request-waits.ts";
import { readCapped, readExactly } from "../src/core/kernel/capped.ts";
import { guardedFetch } from "../src/core/kernel/fetch-guard.ts";
import { storedLink } from "../src/core/kernel/link-naming.ts";
import { networkResponseOf, wireResponseOf } from "../src/core/kernel/network.ts";
import type { Network } from "../src/core/kernel/network.ts";
import { readAgainOnce } from "../src/core/kernel/read-again.ts";
import { items } from "../src/core/schema/schema.ts";
import { instanceDatabase } from "./instance-database.ts";
import { storedItem } from "./reading-fixtures.ts";

const PAGE = "https://example.com/";

async function* chunks(...texts: ReadonlyArray<string>): AsyncGenerator<Uint8Array> {
  for (const text of texts) yield await Promise.resolve(new TextEncoder().encode(text));
}

const textOf = (bytes: Uint8Array | null) =>
  bytes === null ? null : new TextDecoder().decode(bytes);

describe("a body read up to a limit", () => {
  it("is whole at the limit and says that it was cut one byte past it", async () => {
    const at = await readCapped(chunks("ab", "cd"), 4);
    const past = await readCapped(chunks("ab", "cde"), 4);

    assert.deepEqual([textOf(at.bytes), at.cut], ["abcd", false]);
    assert.deepEqual([textOf(past.bytes), past.cut], ["abcd", true]);
  });

  it("is refused when it has fewer or more bytes than its announced size", async () => {
    assert.equal(textOf(await readExactly(chunks("ab", "cd"), 4)), "abcd");
    assert.equal(await readExactly(chunks("ab", "c"), 4), null);
    assert.equal(await readExactly(chunks("ab", "cde"), 4), null);
  });
});

const answering = (...answers: ReadonlyArray<string>) => {
  const left = [...answers];

  return vi.fn<() => Promise<string>>(() => Promise.resolve(left.shift() ?? "none"));
};

const missed = (answer: string) => answer === "missed";

describe("a read that may miss a row that is just being written", () => {
  it("is tried once more, and not again", async () => {
    const [second, never, first] = [
      answering("missed", "found"),
      answering("missed", "missed", "found"),
      answering("found"),
    ];

    assert.equal(await readAgainOnce(second, missed), "found");
    assert.equal(await readAgainOnce(never, missed), "missed");
    assert.equal(await readAgainOnce(first, missed), "found");
    assert.deepEqual(
      [second, never, first].map(({ mock }) => mock.calls.length),
      [2, 2, 1],
    );
  });

  it("is not tried again once the work was cancelled", async () => {
    const read = answering("missed", "found");

    await assert.rejects(readAgainOnce(read, missed, AbortSignal.abort()));
    assert.equal(read.mock.calls.length, 1);
  });
});

const reading = (get: Network["get"]) =>
  guardedFetch(
    {
      get,
      post: () => Promise.reject(new Error("not asked")),
      request: () => Promise.reject(new Error("not asked")),
    },
    `${PAGE}0`,
    { stopAt: () => false },
    AbortSignal.timeout(60_000),
  );

const redirecting = (times: number) =>
  vi.fn<Network["get"]>((url) => {
    const at = Number(new URL(url).pathname.slice(1));
    const answer =
      at < times
        ? new Response(null, { status: 302, headers: { location: `${PAGE}${String(at + 1)}` } })
        : new Response("Here.", { headers: { "content-type": "text/plain" } });

    return Promise.resolve(networkResponseOf(wireResponseOf(answer)));
  });

describe("a page fetched over the network", () => {
  it("is reached after 20 redirects and refused at the next, without asking for it", async () => {
    const most = await reading(redirecting(20));
    const over = redirecting(21);

    assert.ok(most.kind === "page");
    assert.deepEqual([most.url, most.text], [`${PAGE}20`, "Here."]);
    assert.deepEqual(await reading(over), { kind: "failed", reason: "redirect-limit" });
    assert.equal(over.mock.calls.length, 21);
  });

  it("is given up after 8 seconds without an answer, also when the whole fetch may take longer", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    try {
      const outcome = reading(
        (_url, signal) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener("abort", () => {
              reject(new Error("aborted"));
            });
          }),
      );
      const ended = vi.fn<() => void>();

      void outcome.then(ended);
      await vi.advanceTimersByTimeAsync(HOP_DEADLINE_MS - 1);
      assert.equal(ended.mock.calls.length, 0);
      await vi.advanceTimersByTimeAsync(1);
      assert.equal(ended.mock.calls.length, 1);
      assert.deepEqual(await outcome, { kind: "failed", reason: "timeout" });
    } finally {
      vi.useRealTimers();
    }
  });
});

const VIDEO = "https://youtube.com/watch?v=abc123";
const SHARED = "https://youtu.be/abc123?si=token";

describe("the Item that an address names", () => {
  it("is the oldest of several stored under older ways to write it", async () => {
    using stored = instanceDatabase();
    const { db } = stored;

    const oldest = `${SHARED}-z`;

    await storedItem(db, { normalizedUrl: oldest });
    await storedItem(db, { normalizedUrl: SHARED });

    assert.equal((await storedLink(db, VIDEO)).normalizedUrl, oldest);
  });

  it("is the one stored under that address, before an older way to write it", async () => {
    using stored = instanceDatabase();
    const { db } = stored;
    const named = async () => (await storedLink(db, SHARED)).normalizedUrl;

    assert.equal(parseLink(SHARED).normalizedUrl, VIDEO);
    await storedItem(db, { normalizedUrl: SHARED });
    assert.equal(await named(), SHARED);

    for (const order of [
      [VIDEO, SHARED],
      [SHARED, VIDEO],
    ]) {
      await db.delete(items);
      for (const normalizedUrl of order) await storedItem(db, { normalizedUrl });
      assert.equal(await named(), VIDEO);
    }
  });
});
