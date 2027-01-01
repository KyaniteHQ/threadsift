import assert from "node:assert/strict";

import { describe, it, vi } from "vitest";

import { utf8Length } from "../src/core/contract/encoding.ts";
import { MIN_ARTICLE_WORDS, STATEMENT_JSON_BYTES } from "../src/core/contract/limits.ts";
import { parseLink } from "../src/core/contract/links.ts";
import { readSuppliedPage } from "../src/core/kernel/article.ts";
import { readCapped, readExactly } from "../src/core/kernel/capped.ts";
import { guardedFetch } from "../src/core/kernel/fetch-guard.ts";
import { jsonArrays } from "../src/core/kernel/json-arrays.ts";
import { storedLink } from "../src/core/kernel/link-naming.ts";
import { imagesIn } from "../src/core/kernel/markdown-images.ts";
import { networkResponseOf, wireResponseOf } from "../src/core/kernel/network.ts";
import type { Network } from "../src/core/kernel/network.ts";
import { readAgainOnce } from "../src/core/kernel/read-again.ts";
import { rateLimitResetAt, retryAfterMs } from "../src/core/kernel/retry-after.ts";
import { items } from "../src/core/schema/schema.ts";
import { instanceDatabase } from "./instance-database.ts";
import { storedItem } from "./reading-fixtures.ts";
import { withSteppedClock } from "./stepped-clock.ts";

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

async function* stalled(signal: AbortSignal): AsyncGenerator<Uint8Array> {
  yield new TextEncoder().encode("<title>Half");
  await new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => {
      reject(new Error("aborted"));
    });
  });
}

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
  it("is read in the character set that only its HTML names, and as UTF-8 when it is UTF-8", async () => {
    const head = '<meta charset="windows-1254"><title>';
    const turkish = new Uint8Array([...new TextEncoder().encode(head), 0xc7, 0xfe]);
    const utf8 = new TextEncoder().encode(`${head}Çş`);

    for (const body of [turkish, utf8]) {
      const page = await reading(() =>
        Promise.resolve(
          networkResponseOf(
            wireResponseOf(new Response(body, { headers: { "content-type": "text/html" } })),
          ),
        ),
      );

      assert.ok(page.kind === "page");
      assert.equal(page.text, `${head}Çş`);
    }
  });

  it("is reached after 20 redirects and refused at the next, without asking for it", async () => {
    const most = await reading(redirecting(20));
    const over = redirecting(21);

    assert.ok(most.kind === "page");
    assert.deepEqual([most.url, most.text], [`${PAGE}20`, "Here."]);
    assert.deepEqual(await reading(over), { kind: "failed", reason: "redirect-limit" });
    assert.equal(over.mock.calls.length, 21);
  });

  it("is given up after 8 seconds when the site answers and then stops in the middle of the page", async () => {
    await withSteppedClock(async (step) => {
      const outcome = reading((_url, signal) =>
        Promise.resolve(
          networkResponseOf({
            status: 200,
            header: (name) => (name === "content-type" ? "text/html" : null),
            body: stalled(signal),
          }),
        ),
      );
      const ended = vi.fn<() => void>();

      void outcome.then(ended);
      await step(7999);
      assert.equal(ended.mock.calls.length, 0);
      await step(1);
      assert.deepEqual(await Promise.race([outcome, Promise.resolve("still reading")]), {
        kind: "failed",
        reason: "timeout",
      });
    });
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
      await vi.advanceTimersByTimeAsync(7999);
      assert.equal(ended.mock.calls.length, 0);
      await vi.advanceTimersByTimeAsync(1);
      assert.equal(ended.mock.calls.length, 1);
      assert.deepEqual(await outcome, { kind: "failed", reason: "timeout" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("is still read when another job held the thread past the 8 seconds and the answer was already there", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    try {
      const answered = Promise.withResolvers<null>();
      const outcome = reading(async (url, signal, headers) => {
        await answered.promise;
        signal.throwIfAborted();

        return redirecting(0)(url, signal, headers);
      });

      vi.advanceTimersToNextTimer();
      answered.resolve(null);

      assert.equal((await outcome).kind, "page");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("rows sent to the database in one statement", () => {
  it("are split by their size in bytes, not in letters, and none is lost", () => {
    const rows = Array.from({ length: 40 }, (_, at) =>
      JSON.stringify(`${String(at)}${"漢".repeat(30_000)}`),
    );
    const arrays = jsonArrays(rows);

    assert.ok(arrays.length > 1);
    assert.ok(arrays.every((array) => utf8Length(array) <= STATEMENT_JSON_BYTES));
    assert.equal(arrays.map((array) => array.slice(1, -1)).join(","), rows.join(","));
  });
});

describe("the time a site asks to wait", () => {
  it("is read from a number of seconds and from each way to write a date", () => {
    const now = Date.UTC(2026, 11, 26, 10, 0, 0);

    for (const header of [
      "300",
      "Sat, 26 Dec 2026 10:05:00 GMT",
      "Saturday, 26-Dec-26 10:05:00 GMT",
      "Sat Dec 26 10:05:00 2026",
    ]) {
      assert.equal(retryAfterMs(header, now), 300_000, header);
    }

    assert.equal(retryAfterMs("Sat, 26 Dec 2026 09:00:00 GMT", now), 0);
    assert.equal(retryAfterMs("soon", now), null);
  });

  it("holds a limited service until the reset it names, and never longer than a day", () => {
    const now = Date.UTC(2026, 11, 26, 10);

    assert.equal(rateLimitResetAt(String(now / 1000 + 60), now), now + 60_000);
    assert.equal(rateLimitResetAt(String(now), now), now + 86_400_000);

    for (const past of [String(now / 1000), "-1", "soon", "", null]) {
      assert.equal(rateLimitResetAt(past, now), null);
    }
  });
});

it("a picture that the Markdown names twice is the first of the two", () => {
  const markdown = "![p][a]\n\n[a]: https://e.com/1.png\n\n[a]: https://e.com/2.png";
  const images = imagesIn(markdown);

  assert.deepEqual(
    images.map(({ destination }) => destination),
    ["https://e.com/1.png"],
  );

  const page = (words: number) =>
    readSuppliedPage({
      title: "A picture",
      markdown: `😀 ${"漢".repeat(words - 2)}\n\n${markdown}`,
    });
  const article = page(MIN_ARTICLE_WORDS);
  assert.equal(article.words, MIN_ARTICLE_WORDS);
  assert.deepEqual(article.images, imagesIn(article.postText));
  assert.deepEqual(page(MIN_ARTICLE_WORDS - 1).images, []);
});

const VIDEO = "https://youtube.com/watch?v=abc123";
const MOBILE = "https://m.youtube.com/watch?v=abc123";

describe("the Item that an address names", () => {
  it("is the oldest of several stored under other ways to write it", async () => {
    using stored = instanceDatabase();
    const { db } = stored;

    const oldest = `${MOBILE}&z=1`;

    await storedItem(db, { normalizedUrl: oldest });
    await storedItem(db, { normalizedUrl: MOBILE });

    assert.equal((await storedLink(db, VIDEO)).normalizedUrl, oldest);
  });

  it("is the one stored under that address, before another way to write it", async () => {
    using stored = instanceDatabase();
    const { db } = stored;
    const named = async () => (await storedLink(db, MOBILE)).normalizedUrl;

    assert.equal(
      parseLink("https://m.youtube.com/watch?t=1&?v=abc123").normalizedUrl,
      VIDEO,
      "dropping the timestamp reveals the video id",
    );
    assert.equal(parseLink(MOBILE).normalizedUrl, VIDEO);
    await storedItem(db, { normalizedUrl: MOBILE });
    assert.equal(await named(), MOBILE);

    for (const order of [
      [VIDEO, MOBILE],
      [MOBILE, VIDEO],
    ]) {
      await db.delete(items);
      for (const normalizedUrl of order) await storedItem(db, { normalizedUrl });
      assert.equal(await named(), VIDEO);
    }
  });
});
