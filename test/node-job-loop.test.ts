import assert from "node:assert/strict";
import { setTimeout } from "node:timers/promises";

import { afterEach, beforeEach, describe, it, vi } from "vitest";
import { z } from "zod";

import { NOTHING } from "../src/core/contract/nothing.ts";
import { HOUR_MS } from "../src/core/contract/time-units.ts";
import { JobLoop } from "../src/targets/node/job-loop.ts";
import { claims, releaseClaim } from "./claim-fixtures.ts";
import { botProviderInstance } from "./grok-bot-provider-fixtures.ts";
import { snapshotDatabase } from "./instance-database.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { saveProvider, until } from "./library-fixtures.ts";
import { silent } from "./loopback-server.ts";
import { outsideServer } from "./outside-server.ts";
import { storedItem } from "./reading-fixtures.ts";

const EARLY_WORK_MS = 200;

const JobSchema = z.object({ state: z.string(), claim_expires: z.number().nullable() });

const TaskSchema = z.object({ state: z.string(), refusal: z.string().nullable() });

async function digestLoop(instance: Instance, attempts: number): Promise<JobLoop> {
  await instance.setUp();
  await saveProvider(instance);

  return loopWithDigest(instance, attempts);
}

async function loopWithDigest(
  instance: Instance,
  attempts: number,
  network = instance.core.network,
): Promise<JobLoop> {
  const ports = () => ({ ...instance.core, network, jobs: loop.queue });
  const loop = new JobLoop(ports, ports);

  instance.database.exec(
    "insert into jobs (kind, item_id, state, next_attempt_at, attempts, stale_requeues, attempt_generation) select 'digest', id, 'queued', 0, ?, 0, generation from items where id = ?",
    attempts,
    await storedItem(instance.core.db),
  );

  return loop;
}

function stopClis(instance: Instance): void {
  for (const runner of instance.core.ai.cli) runner.stop();
}

const untriedAgain = (instance: Instance, attempts: number) =>
  instance.database.rowCount(
    "jobs",
    `state = 'queued' and attempts = ${String(attempts)} and claim_expires is null`,
  );

async function stoppedLibrary(fakeAiAddress: string): Promise<Uint8Array> {
  const instance = await Instance.start({ secretKey: SECRET_KEY, fakeAiAddress });

  try {
    await instance.setUp();
    await saveProvider(instance);

    const waiting = await storedItem(instance.core.db);
    const running = await storedItem(instance.core.db);

    instance.database.exec(
      "insert into jobs (kind, item_id, state, next_attempt_at, claim_expires, attempts, stale_requeues) values ('digest', ?, 'queued', 0, null, 0, 0), ('digest', ?, 'running', 0, ?, 0, 0)",
      waiting,
      running,
      Date.now() + HOUR_MS,
    );

    return await snapshotDatabase(instance.databaseFile);
  } finally {
    await instance.close();
  }
}

describe("the job loop of the container", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does the scheduled work once a minute", async () => {
    const instance = await Instance.start();

    try {
      releaseClaim(instance, "sweep");
      vi.advanceTimersByTime(59_999);
      await setTimeout(EARLY_WORK_MS);
      assert.deepEqual(claims(instance, "sweep"), []);
      vi.advanceTimersByTime(1);
      await until(
        "the scheduled work started",
        () => claims(instance, "sweep"),
        ({ length }) => length === 1,
      );
    } finally {
      await instance.close();
    }
  });

  it("looks for a job that became due every 5 seconds", async () => {
    const instance = await Instance.start();

    try {
      await instance.setUp();
      const itemId = await storedItem(instance.core.db);

      instance.database.exec(
        "insert into jobs (kind, item_id, state, next_attempt_at, attempts, stale_requeues) values ('digest', ?, 'queued', 0, 0, 0)",
        itemId,
      );
      const untouched = () =>
        instance.database.rowCount(
          "jobs",
          "state = 'queued' and attempts = 0 and next_attempt_at = 0",
        );

      assert.equal(untouched(), 1);
      vi.advanceTimersByTime(4999);
      await setTimeout(EARLY_WORK_MS);
      assert.equal(untouched(), 1);
      vi.advanceTimersByTime(1);
      await until("the due job was taken", untouched, (left) => left === 0);
    } finally {
      await instance.close();
    }
  });

  it("stays stopped when the stop comes while it is still starting", async () => {
    const instance = await Instance.start();

    try {
      const ports = () => instance.core;
      const loop = new JobLoop(ports, ports);
      const timers = vi.getTimerCount();
      const starting = loop.start();

      await loop.stop(NOTHING);
      await starting;

      assert.equal(vi.getTimerCount(), timers);
    } finally {
      await instance.close();
    }
  });

  it("gives a job that a planned stop cut off back without counting it as a crash", async () => {
    const instance = await Instance.start();

    try {
      const ports = () => instance.core;
      const loop = new JobLoop(ports, ports);

      await loop.start();

      const itemId = await storedItem(instance.core.db);

      instance.database.exec(
        "insert into jobs (kind, item_id, state, next_attempt_at, claim_expires, attempts, stale_requeues, claims) values ('digest', ?, 'running', 5, ?, 1, 0, 4)",
        itemId,
        Date.now() + HOUR_MS,
      );
      await loop.stop(NOTHING);

      assert.equal(
        instance.database.rowCount(
          "jobs",
          "state = 'queued' and attempts = 1 and claims = 4 and claim_expires is null and next_attempt_at = 5",
        ),
        1,
      );
    } finally {
      await instance.close();
    }
  });

  it.each([0, 2])(
    "does not count a planned stop during a call of a CLI as a failure, after %i of them",
    async (attempts) => {
      const model = await silent();
      const instance = await Instance.start({ secretKey: SECRET_KEY, fakeAiAddress: model.url });

      vi.spyOn(instance.core.jobs, "wake").mockImplementation(NOTHING);

      try {
        const loop = await digestLoop(instance, attempts);

        await loop.start();
        await until("the job asks the model", model.open, (open) => open === 1);
        loop.queue.wake();
        await loop.stop(() => {
          stopClis(instance);
        });

        assert.equal(untriedAgain(instance, attempts), 1);
        assert.deepEqual(
          instance.database.rows(TaskSchema, "select state, refusal from ai_tasks"),
          [{ state: "failed", refusal: "lease-lost" }],
        );
      } finally {
        await model.stop();
        await instance.close();
      }
    },
  );

  it.each([0, 2])(
    "does not count a planned stop just before a call of a CLI is recorded as a failure, after %i of them",
    async (attempts) => {
      const model = await silent();
      const instance = await Instance.start({ secretKey: SECRET_KEY, fakeAiAddress: model.url });

      vi.spyOn(instance.core.jobs, "wake").mockImplementation(NOTHING);

      try {
        const loop = await digestLoop(instance, attempts);
        const [runner] = instance.core.ai.cli;
        const clisStopped = Promise.withResolvers<null>();
        const stopped = Promise.withResolvers<unknown>();

        assert.ok(runner !== undefined);

        const { inPlace } = runner;

        vi.spyOn(runner, "inPlace").mockImplementation((signal, work) =>
          inPlace(signal, async () => {
            stopped.resolve(
              loop.stop(() => {
                stopClis(instance);
                clisStopped.resolve(null);
              }),
            );
            await clisStopped.promise;

            return work();
          }),
        );
        await loop.start();
        await stopped.promise;

        assert.equal(untriedAgain(instance, attempts), 1);
        assert.equal(instance.database.rowCount("ai_tasks", "1"), 0);
      } finally {
        await model.stop();
        await instance.close();
      }
    },
  );

  it("records the send to the Grok Bot that a planned stop waits for, so that it is not sent again", async () => {
    const accepted = Promise.withResolvers<Response>();
    const outside = await outsideServer(() => accepted.promise);
    const instance = await botProviderInstance();

    vi.spyOn(instance.core.jobs, "wake").mockImplementation(NOTHING);

    try {
      const loop = await loopWithDigest(instance, 0, outside.network);

      await loop.start();
      await until(
        "the job sends its task",
        () => outside.asked.length,
        (sends) => sends === 1,
      );
      await loop.stop(() => {
        accepted.resolve(new Response(null));
      });

      assert.equal(untriedAgain(instance, 0), 1);
      assert.equal(
        instance.database.rowCount("ai_tasks", "state = 'running' and sent_at is not null"),
        1,
      );
      assert.equal(outside.asked.length, 1);
    } finally {
      accepted.resolve(new Response(null));
      await outside.stop();
      await instance.close();
    }
  });

  it("reads a new link while the Digests that were queued before it wait for the Provider", async () => {
    const model = await silent();
    const instance = await Instance.start({ secretKey: SECRET_KEY, fakeAiAddress: model.url });

    vi.spyOn(instance.core.jobs, "wake").mockImplementation(NOTHING);

    const ports = () => ({ ...instance.core, jobs: loop.queue });
    const loop = new JobLoop(ports, ports);
    const jobsOf = (kind: string, state: string) =>
      instance.database.rowCount("jobs", `kind = '${kind}' and state = '${state}'`);

    try {
      await instance.setUp();
      await saveProvider(instance);

      for (const kind of ["digest", "digest", "digest", "digest", "fetch"]) {
        instance.database.exec(
          "insert into jobs (kind, item_id, address, state, next_attempt_at, attempts, stale_requeues) values (?1, ?2, iif(?1 = 'fetch', 'https://new.invalid/', null), 'queued', 0, 0, 0)",
          kind,
          await storedItem(instance.core.db),
        );
      }

      await loop.start();
      await until(
        "the new link had its turn",
        () => instance.database.rowCount("jobs", "kind = 'fetch' and claims > 2"),
        (turns) => turns === 1,
      );
      await until("the Provider was asked", model.open, (open) => open === 2);
      assert.deepEqual([jobsOf("digest", "running"), jobsOf("digest", "queued")], [2, 2]);
    } finally {
      await loop.stop(() => {
        for (const runner of instance.core.ai.cli) runner.stop();
      });
      await model.stop();
      await instance.close();
    }
  });

  it("does not count a minute of waiting for a place at the Provider as a failure", async () => {
    const model = await silent();
    const instance = await Instance.start({ secretKey: SECRET_KEY, fakeAiAddress: model.url });
    const waits: Array<AbortController> = [];
    const deadlineAfter = AbortSignal.timeout.bind(AbortSignal);

    vi.spyOn(AbortSignal, "timeout").mockImplementation((milliseconds) => {
      if (milliseconds !== 60_000) return deadlineAfter(milliseconds);

      const wait = new AbortController();

      waits.push(wait);

      return wait.signal;
    });

    try {
      await instance.setUp();
      await saveProvider(instance);

      const [runner] = instance.core.ai.cli;
      const left = Promise.withResolvers<null>();

      assert.ok(runner !== undefined);

      const busy = [1, 2].map(() =>
        runner.inPlace(new AbortController().signal, () => left.promise),
      );

      instance.database.exec(
        "insert into jobs (kind, item_id, state, next_attempt_at, attempts, stale_requeues) values ('digest', ?, 'queued', 0, 0, 0)",
        await storedItem(instance.core.db),
      );
      instance.core.jobs.wake();
      await until(
        "the job waits for a place",
        () => waits.length,
        (length) => length === 1,
      );
      waits[0]?.abort();
      await until(
        "the job waits again",
        () => waits.length,
        (length) => length === 2,
      );
      assert.equal(instance.database.rowCount("ai_tasks", "1"), 0);
      left.resolve(null);
      await Promise.all(busy);
      await until("the job asks the model", model.open, (open) => open === 1);
      assert.equal(instance.database.rowCount("jobs", "state = 'running' and attempts = 0"), 1);
    } finally {
      vi.restoreAllMocks();
      await model.stop();
      await instance.close();
    }
  });

  it("takes over the job that the last process was running, and holds the claims it makes itself, when it starts", async () => {
    const model = await silent();
    const snapshot = await stoppedLibrary(model.url);
    const started = Date.now();
    const instance = await Instance.start({
      snapshot,
      secretKey: SECRET_KEY,
      fakeAiAddress: model.url,
    });

    try {
      await until("both jobs ask the model", model.open, (open) => open === 2);

      const held = instance.database
        .rows(JobSchema, "select state, claim_expires from jobs where kind = 'digest'")
        .map(({ state, claim_expires }) => [state, (claim_expires ?? 0) > started]);

      assert.deepEqual(held, [
        ["running", true],
        ["running", true],
      ]);
      assert.equal(model.open(), 2);
      vi.advanceTimersByTime(5000);
      await setTimeout(EARLY_WORK_MS);
      assert.equal(model.open(), 2);
    } finally {
      await model.stop();
      await instance.close();
    }
  });
});
