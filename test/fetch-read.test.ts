import assert from "node:assert/strict";

import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { z } from "zod";

import { claimNextDue, runJob } from "../src/core/compose/jobs.ts";
import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { GITHUB_WAIT } from "../src/core/contract/job-contract.ts";
import { HOUR_MS, MINUTE_MS } from "../src/core/contract/time-units.ts";
import { digestSupplied } from "../src/core/digest-state/supplied-digest.ts";
import type { ClaimedIntakeJob } from "../src/core/jobs/job-outcome.ts";
import { items } from "../src/core/schema/schema.ts";
import { fetchHandler } from "../src/features/fetch/core/fetch-job.ts";
import { readJob } from "../src/features/fetch/core/fetch-read.ts";
import { outcomeOfFetched } from "../src/features/fetch/core/fetch-settle.ts";
import { pluginPage } from "../src/features/fetch/core/plugin-fetch.ts";
import { atClock } from "./clock-fixtures.ts";
import { recordingFetcher } from "./fetcher-record.ts";
import { Instance } from "./instance.ts";
import { paste, until } from "./library-fixtures.ts";
import { outsideServer } from "./outside-server.ts";
import { keepPassage, textHolding } from "./passage-fixtures.ts";
import { redditItem, redditAddressOf } from "./reddit-fixtures.ts";
import { withSteppedClock } from "./stepped-clock.ts";

const DEADLINE_MS = 10_000;

const PASSAGE = "the passage that was kept";

const SENT_LATER = {
  title: "Growing",
  topic: "Reading",
  tags: ["sent"],
  keyPoints: ["One point"],
};

const TOO_MANY_BYTES = 6 * 1024 * 1024;

const JobIdSchema = z.object({ id: z.number() });

const webPage = (bytes: number) =>
  `<!doctype html><title>From the site</title><!--${"x".repeat(bytes)}--><article>${"<p>What the site itself says about its own subject.</p>".repeat(20)}</article>`;

const claiming = (module: string) => ({
  module,
  matches: () => Promise.resolve(true),
  fetch: () => Promise.resolve({ markdown: `Read by ${module}.`, title: module }),
});

const DEAF = {
  module: "deaf",
  matches: () => Promise.resolve(true),
  fetch: () => new Promise<never>(() => {}),
};

describe("what a fetch job reads, and from whom", () => {
  let instance: Instance;
  let outside: Awaited<ReturnType<typeof outsideServer>>;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    outside = await outsideServer(() => new Response(null, { status: 404 }));
  });

  afterAll(async () => {
    await instance.close();
    await outside.stop();
  });

  const insertFetch = (itemId: number, address: string, later: number) => {
    instance.database.exec(
      `insert into jobs (kind, item_id, address, state, attempts, next_attempt_at, claim_expires, stale_requeues)
         values ('fetch', ?, ?, 'running', 0, 1, ?, 0)`,
      itemId,
      address,
      later - HOUR_MS,
    );
  };

  const claimedFetch = async (itemId: number, address: string): Promise<ClaimedIntakeJob> => {
    const later = Date.now() + 2 * HOUR_MS;

    insertFetch(itemId, address, later);

    const job = await atClock(
      () => later,
      () => claimNextDue(instance.core),
    );

    assert.ok(job?.kind === "fetch" && job.itemId === itemId, "the fetch job is claimed");

    return job;
  };

  const recordingPorts = () => {
    const asked: Array<string> = [];
    const { matches, fetch } = recordingFetcher(asked);

    return {
      asked,
      ports: {
        ...instance.core,
        network: outside.network,
        fetchers: [
          { module: "recording", matches: (url: string) => Promise.resolve(matches(url)), fetch },
        ],
      },
    };
  };

  it("fails, so that the job runs again, when time runs out on a page the browser sent", async () => {
    const id = await paste(instance, "sent", { title: "Sent" });
    const address = "https://example.com/sent";
    const page = { title: "Sent", markdown: "What the browser saw." };

    await assert.rejects(
      readJob(
        instance.core,
        await claimedFetch(id, address),
        { page, address },
        AbortSignal.abort(),
      ),
      /timed out on a supplied page/u,
    );
  });

  it("never asks a plug-in for a Reddit post, because its text is not read", async () => {
    const { asked, ports } = recordingPorts();
    const id = redditItem(instance, "plugged");
    const job = await claimedFetch(id, redditAddressOf("plugged"));

    await readJob(ports, job, null, AbortSignal.timeout(DEADLINE_MS));
    assert.deepEqual(asked, []);
  });

  it("asks a plug-in before the site, and the site not at all when the plug-in claims the link or fails", async () => {
    const asked: Array<string> = [];
    const site = await outsideServer(
      () => new Response(webPage(0), { headers: { "content-type": "text/html" } }),
    );
    const { fetch } = recordingFetcher(asked);
    const id = await paste(instance, "plug-in", { title: "Plug-in" });
    const job = await claimedFetch(id, "https://example.com/plug-in");
    const readWith = (matches: () => Promise<boolean>) =>
      readJob(
        { ...instance.core, network: site.network, fetchers: [{ module: "one", matches, fetch }] },
        job,
        null,
        AbortSignal.timeout(DEADLINE_MS),
      );

    try {
      const claimed = await readWith(() => Promise.resolve(true));

      assert.ok(claimed.kind === "fetched" && claimed.fetched.status === "ok");
      assert.equal(claimed.fetched.found.title, "From the catch-all plug-in");
      assert.deepEqual(await readWith(() => Promise.reject(new Error("The plug-in broke"))), {
        kind: "fetched",
        fetched: { status: "unreadable" },
      });
      assert.deepEqual(site.asked, []);

      const left = await readWith(() => Promise.resolve(false));

      assert.ok(left.kind === "fetched" && left.fetched.status === "ok");
      assert.equal(left.fetched.found.title, "From the site");
    } finally {
      await site.stop();
    }
  });

  it("keeps the saved text, author, Highlights and a Digest that came with the link when the page has grown too large to read", async () => {
    let bytes = 0;
    const site = await outsideServer(
      () =>
        new Response(
          webPage(bytes).replace(
            "<article>",
            `<meta name="author" content="Ada">$&<p>${textHolding(PASSAGE)}</p>`,
          ),
          { headers: { "content-type": "text/html" } },
        ),
    );
    const address = "https://example.com/growing";
    const id = await paste(instance, "growing", { title: "Growing" });
    const readAgain = async () => {
      const later = Date.now() + 2 * HOUR_MS;

      insertFetch(id, address, later);

      const [job] = instance.database.rows(
        JobIdSchema,
        "select max(id) as id from jobs where kind = 'fetch' and item_id = ?",
        id,
      );

      assert.ok(job !== undefined);
      await atClock(
        () => later,
        () => runJob({ ...instance.core, network: site.network }, job.id),
      );

      return instance.detail(id);
    };

    try {
      const read = await readAgain();

      assert.equal(read.author, "Ada");
      await keepPassage(instance, id, PASSAGE);
      bytes = TOO_MANY_BYTES;

      const held = await instance.detail(id);

      await instance.core.db.batch(digestSupplied(instance.core.db, eq(items.id, id), SENT_LATER));

      const grown = await readAgain();

      assert.equal(site.asked.length, 2);
      assert.deepEqual(
        [grown.fetch, grown.author, grown.kind, grown.postText, grown.highlights.items],
        ["too-large", held.author, "article", held.postText, held.highlights.items],
      );
      await until(
        "the Digest sent with the link is stored",
        () => instance.detail(id),
        ({ digest }) => digest?.keyPoints[0] === SENT_LATER.keyPoints[0],
      );
    } finally {
      await site.stop();
    }
  });

  it("reads a link that two plug-ins claim with the one that is named first", async () => {
    const answer = await pluginPage(
      [claiming("one"), claiming("two")],
      "https://example.com/both",
      AbortSignal.timeout(DEADLINE_MS),
    );

    assert.ok(answer.kind === "page");
    assert.equal(answer.page.title, "one");
  });

  it("keeps the page that the browser sent, also when a plug-in claims the link", async () => {
    const { asked, ports } = recordingPorts();
    const address = "https://example.com/seen-while-signed-in";
    const id = await paste(instance, "signed-in", { title: "Signed in" });
    const read = await readJob(
      ports,
      await claimedFetch(id, address),
      { page: { title: "Sent", markdown: "What the browser saw." }, address },
      AbortSignal.timeout(DEADLINE_MS),
    );

    assert.ok(read.kind === "fetched" && read.fetched.status === "ok");
    assert.equal(read.fetched.found.title, "Sent");
    assert.deepEqual(asked, []);
  });

  it.for([
    ["an article", "https://site.test/long", "Words of the page that the browser saw. ".repeat(20)],
    ["a short text", "https://site.test/short", "Few words."],
    ["a video", "https://vimeo.com/76979871", "Words below the video."],
  ] as const)(
    "shortens the long title that the browser sent with %s",
    async ([, url, markdown]) => {
      const { item } = await instance.read("POST", "/api/v1/items", SavedItemResponseSchema, {
        url,
        page: { title: "🌿".repeat(2000), markdown },
      });

      await instance.settledItem(item.id);
      assert.equal((await instance.detail(item.id)).title, `${"🌿".repeat(1024)}…`);
    },
  );

  it("never asks a plug-in for a repository", async () => {
    const { asked, ports } = recordingPorts();
    const address = "https://github.com/owner/mirror";
    const id = await paste(instance, "repository", { title: "Repository" });

    await readJob(ports, await claimedFetch(id, address), null, AbortSignal.timeout(DEADLINE_MS));
    assert.deepEqual(asked, []);
  });

  it("stops waiting for a plug-in that ignores the end of its time", async () => {
    const deadline = AbortSignal.timeout(50);

    assert.deepEqual(await pluginPage([DEAF], "https://example.com/deaf", deadline), {
      kind: "failed",
      status: "timeout",
    });
  });

  it("reads an article from a page of more than 512 KB", async () => {
    const site = await outsideServer(
      () => new Response(webPage(700_000), { headers: { "content-type": "text/html" } }),
    );

    try {
      const id = await paste(instance, "heavy", { title: "Heavy" });
      const read = await readJob(
        { ...instance.core, network: site.network },
        await claimedFetch(id, "https://example.com/heavy"),
        null,
        AbortSignal.timeout(DEADLINE_MS),
      );

      assert.ok(read.kind === "fetched" && read.fetched.status === "ok");
      assert.equal(read.fetched.found.content?.kind, "article");
    } finally {
      await site.stop();
    }
  });

  it("ends an attempt after 2 minutes, whatever it waits for", async () => {
    const id = await paste(instance, "stalled", { title: "Stalled" });
    const job = await claimedFetch(id, "https://example.com/stalled");
    const ended = vi.fn<() => void>();

    await withSteppedClock(async (step) => {
      const attempt = fetchHandler.attempt({ ...instance.core, fetchers: [DEAF] }, job).then(ended);

      await step(2 * MINUTE_MS - 1);
      assert.equal(ended.mock.calls.length, 0);
      await step(1);
      await attempt;
    });
  });

  it("gives up on a rate limit only at the third attempt, and counts no attempt while it waits for its turn", async () => {
    const id = await paste(instance, "limited", { title: "Limited" });
    const job = await claimedFetch(id, "https://example.com/limited");
    const waitsUntil = Date.now() + HOUR_MS;

    const outcomes = async (limited: boolean) =>
      (
        await Promise.all(
          [0, 1, 2].map((attempts) =>
            Promise.resolve(
              outcomeOfFetched(
                instance.core,
                { ...job, attempts },
                { status: "waiting", until: waitsUntil, limited, wait: GITHUB_WAIT },
                AbortSignal.timeout(DEADLINE_MS),
              ),
            ),
          ),
        )
      ).map(
        (outcome) => "deferredUntil" in outcome && [outcome.deferredUntil, outcome.countsAttempt],
      );

    assert.deepEqual(await outcomes(true), [[waitsUntil, true], [waitsUntil, true], false]);
    assert.deepEqual(
      await outcomes(false),
      [0, 1, 2].map(() => [waitsUntil, false]),
    );
  });
});
