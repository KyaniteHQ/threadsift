import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { claimNextDue } from "../src/core/compose/jobs.ts";
import { HOUR_MS } from "../src/core/contract/time-units.ts";
import type { ClaimedIntakeJob } from "../src/core/jobs/job-outcome.ts";
import { readJob } from "../src/features/fetch/core/fetch-read.ts";
import { atClock } from "./clock-fixtures.ts";
import { recordingFetcher } from "./fetcher-record.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { outsideServer } from "./outside-server.ts";
import { readerOf, redditAddressOf, threadOf } from "./reader-thread-fixtures.ts";

const DEADLINE_MS = 10_000;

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

  const claimedFetch = async (itemId: number, address: string): Promise<ClaimedIntakeJob> => {
    const later = Date.now() + 2 * HOUR_MS;

    instance.database.exec(
      `insert into jobs (kind, item_id, address, state, attempts, next_attempt_at, claim_expires)
         values ('fetch', ?, ?, 'running', 0, 1, ?)`,
      itemId,
      address,
      later - HOUR_MS,
    );

    const job = await atClock(
      () => later,
      () => claimNextDue(instance.core),
    );

    assert.ok(job?.kind === "fetch" && job.itemId === itemId, "the fetch job is claimed");

    return job;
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

  it("asks a plug-in for a Reddit post only while the library holds no thread of it", async () => {
    const asked: Array<string> = [];
    const { matches, fetch } = recordingFetcher(asked);
    const ports = {
      ...instance.core,
      network: outside.network,
      fetchers: [
        { module: "recording", matches: (url: string) => Promise.resolve(matches(url)), fetch },
      ],
    };
    const id = await readerOf(() => instance).paste("held1", { content: threadOf("held1") });

    await instance.settledItem(id);

    const job = await claimedFetch(id, redditAddressOf("held1"));

    await readJob(ports, job, null, AbortSignal.timeout(DEADLINE_MS));
    assert.deepEqual(asked, []);

    instance.database.exec("delete from threads where item_id = ?", id);

    const answer = await readJob(ports, job, null, AbortSignal.timeout(DEADLINE_MS));

    assert.deepEqual(asked, [redditAddressOf("held1")]);
    assert.ok(answer.kind === "fetched" && answer.fetched.status === "ok");
  });
});
