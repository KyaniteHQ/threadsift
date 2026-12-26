import assert from "node:assert/strict";

import { afterAll, afterEach, beforeAll, beforeEach, describe, it, vi } from "vitest";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { MAX_ATTEMPTS } from "../src/core/contract/job-contract.ts";
import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { readJob } from "../src/features/fetch/core/fetch-read.ts";
import { countRefusal } from "../src/features/reddit/core/reddit-account-states.ts";
import type { Instance } from "./instance.ts";
import { REDDIT_THREAD } from "./library-fixtures.ts";
import { outsideServer } from "./outside-server.ts";
import { postListing, redditAddressOf, threadOf } from "./reader-thread-fixtures.ts";
import {
  LATER,
  SESSION,
  account,
  accountInstance,
  claimedJob,
  connect,
  fetchJob,
} from "./reddit-account-fixtures.ts";

const JOB = 1;
const POST = "q1";
const DEADLINE_MS = 10_000;

const FIRST_PAGE = `/comments/${POST}.json`;
const HIDDEN_REPLIES = `/comments/${POST}/_/hidden1.json`;
const WHO_AM_I = "/api/me.json";
const ARCHIVED_POST = "/api/posts/ids";
const ARCHIVED_COMMENTS = "/api/comments/tree";

const WITH_HIDDEN_REPLIES = JSON.stringify([
  postListing(POST, { num_comments: 2 }),
  {
    kind: "Listing",
    data: {
      children: [
        {
          kind: "more",
          data: { id: "hidden1", parent_id: `t3_${POST}`, count: 1, children: ["hidden1"] },
        },
      ],
    },
  },
]);

const [ARCHIVE_POSTS, ARCHIVE_COMMENTS] = REDDIT_THREAD.map(({ data }) => data.children);

describe("a fetch job that reads a Reddit post with the connected account", () => {
  let instance: Instance;
  let outside: Awaited<ReturnType<typeof outsideServer>>;
  let answers: Readonly<Record<string, () => Response>>;

  beforeAll(async () => {
    outside = await outsideServer(
      (url) => answers[new URL(url).pathname]?.() ?? new Response(null, { status: 404 }),
    );
  });

  beforeEach(async () => {
    outside.asked.length = 0;
    instance = await accountInstance();
    await connect(instance, SESSION);
  });

  afterEach(() => instance.close());
  afterAll(() => outside.stop());

  const paths = () => outside.asked.map(({ url }) => new URL(url).pathname);

  const claimedRead = async (attempts: number) => {
    fetchJob(instance, JOB, {
      state: "queued",
      waitReason: null,
      dueAt: LATER,
      address: redditAddressOf(POST),
      attempts,
    });

    const job = await claimedJob(instance, JOB);

    assert.ok(job.kind === "fetch");
    instance.database.exec("update items set source = 'reddit', kind = 'reddit-post'");

    return job;
  };

  const read = async () => {
    const job = await claimedRead(0);

    const answer = await readJob(
      { ...instance.core, network: outside.network },
      job,
      null,
      AbortSignal.timeout(DEADLINE_MS),
    );

    assert.ok(answer.kind === "fetched");

    return answer.fetched;
  };

  it("ends the session when Reddit refuses the post and does not know the user", async () => {
    answers = {
      [FIRST_PAGE]: () => new Response(null, { status: 403 }),
      [WHO_AM_I]: () => new Response("{}"),
    };

    await read();
    assert.deepEqual(paths().slice(0, 2), [FIRST_PAGE, WHO_AM_I]);
    assert.equal(account(instance)[0]?.state, "expired");
  });

  it("forgets the threads that Reddit refused before when it can read one", async () => {
    const session = { sealedSession: account(instance)[0]?.sealed_session ?? "" };
    const startedAt = Date.now();

    for (const thread of ["a", "b"]) {
      await countRefusal(instance.core, session, { thread, startedAt }, startedAt);
    }

    instance.database.exec("update reddit_account set state_at = state_at - 1000");
    answers = { [FIRST_PAGE]: () => new Response(threadOf(POST)) };

    const fetched = await read();

    assert.ok(fetched.status === "ok" && fetched.found.content?.kind === "thread");
    assert.deepEqual(
      account(instance).map(({ state, refused_count: refused }) => [state, refused]),
      [["connected", 0]],
    );
  });

  it("waits when Reddit limits the account, and reads the archive at the last attempt", async () => {
    answers = {
      [FIRST_PAGE]: () => new Response(null, { status: 429 }),
      [ARCHIVED_POST]: () => Response.json({ data: ARCHIVE_POSTS?.map(({ data }) => data) }),
      [ARCHIVED_COMMENTS]: () => Response.json({ data: ARCHIVE_COMMENTS }),
    };

    const before = Date.now();

    assert.equal((await read()).status, "waiting");
    assert.deepEqual(paths(), [FIRST_PAGE]);

    instance.database.exec("delete from jobs");
    instance.database.exec("delete from items");
    instance.database.exec("update reddit_account set limited_until = null, window_remaining = 1");

    vi.spyOn(instance.core.network, "request").mockImplementation(outside.network.request);
    vi.spyOn(instance.core.network, "get").mockImplementation(outside.network.get);
    await executeClaimed(instance.core, await claimedRead(MAX_ATTEMPTS - 1));

    const { archive, nodes } = (await instance.detail(JOB)).comments;

    assert.equal(nodes.length, 1);
    assert.ok(archive !== null && archive.at >= before);
  });

  it("asks nothing for a minute when Reddit limits it while it reads hidden replies", async () => {
    answers = {
      [FIRST_PAGE]: () => new Response(WITH_HIDDEN_REPLIES),
      [HIDDEN_REPLIES]: () => new Response(null, { status: 429 }),
    };

    const before = Date.now();

    await read();
    assert.ok(paths().includes(HIDDEN_REPLIES));
    assert.ok((account(instance)[0]?.limited_until ?? 0) >= before + MINUTE_MS);
  });
});
