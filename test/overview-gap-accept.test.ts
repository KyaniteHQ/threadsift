import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import { accept } from "./accept-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { saveProvider, until } from "./library-fixtures.ts";
import { proposalRows, readPage } from "./lost-highlight-fixtures.ts";
import {
  body,
  failureOf,
  gapRows,
  jobTopics,
  overviewJobs,
  pasteTopics,
  proposeGap,
  queueOverview,
  rowStates,
  storePage,
} from "./overview-gap-fixtures.ts";
import { removeProposals } from "./proposal-seed.ts";
import { moveClaimBack, nextSweep } from "./weekly-claim-fixtures.ts";

const reject = (instance: Instance, id: number) =>
  instance.send("POST", `/api/proposals/${String(id)}/reject`);

describe("Accept of an overview-gap row", () => {
  let instance: Instance;
  let made: Readonly<Record<string, ReadonlyArray<number>>>;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    made = await pasteTopics(instance, {
      Started: ["a1", "a2"],
      Providerless: ["p1"],
      Busy: ["b1", "b2"],
      Done: ["d1", "d2"],
      Decided: ["x1"],
    });
  });

  after(() => instance.close());

  it("starts one run for the Topic, keeps the Proposal as accepted, and the run reaches no model and its task fails as unreachable", async () => {
    const [first] = made["Started"] ?? [];

    assert.ok(first !== undefined);
    storePage(instance, "Started", { builtFrom: [first], failure: "gave-up" });

    const id = proposeGap(instance, "Started");

    await saveProvider(instance);

    const answer = await accept(instance, id);

    assert.deepEqual([answer.status, answer.body], [200, JSON.stringify({ state: "done" })]);
    assert.deepEqual(jobTopics(instance), ["Started"]);
    assert.deepEqual(gapRows(instance), []);
    assert.deepEqual(proposalRows(instance), [
      { id, kind: "overview-gap", state: "accepted", reason: null },
    ]);

    const again = await accept(instance, id);

    assert.deepEqual([again.status, again.body], [409, body("not-open")]);

    const [task] = await until(
      "a topic_overview task has settled",
      () =>
        instance.database.rows(
          z.object({ state: z.string(), refusal: z.string().nullable() }),
          "select state, refusal from ai_tasks where kind = 'topic_overview' and state <> 'running'",
        ),
      (tasks) => tasks.length > 0,
    );

    assert.deepEqual(task, { state: "failed", refusal: "unreachable" });
    assert.equal(overviewJobs(instance).length, 1);
  });

  it("answers 409 no-provider with no Provider saved, and leaves the row, the marker and the jobs", async () => {
    storePage(instance, "Providerless", { builtFrom: [], failure: "gave-up" });
    instance.database.exec("delete from settings");

    const id = proposeGap(instance, "Providerless");
    const jobs = overviewJobs(instance);
    const answer = await accept(instance, id);

    assert.deepEqual([answer.status, answer.body], [409, body("no-provider")]);
    assert.deepEqual(overviewJobs(instance), jobs);
    assert.equal(failureOf(instance, "Providerless"), "gave-up");
    assert.deepEqual(rowStates(instance).at(-1), [id, "open"]);
    removeProposals(instance);
  });

  it("answers 409 not-current when a queued run of the Topic is open, with no second job", async () => {
    await saveProvider(instance);

    const [oldest] = made["Busy"] ?? [];

    assert.ok(oldest !== undefined);
    queueOverview(instance, oldest);

    const id = proposeGap(instance, "Busy");
    const jobs = overviewJobs(instance);
    const answer = await accept(instance, id);

    assert.deepEqual([answer.status, answer.body], [409, body("not-current")]);
    assert.deepEqual(overviewJobs(instance), jobs);
    assert.deepEqual(rowStates(instance), [[id, "open"]]);
    assert.deepEqual((await readPage(instance)).proposals, []);
    removeProposals(instance);
  });

  it("answers 409 not-current when every Item with a Digest is in the overview", async () => {
    storePage(instance, "Done", { builtFrom: "all" });

    const id = proposeGap(instance, "Done");
    const jobs = overviewJobs(instance);
    const answer = await accept(instance, id);

    assert.deepEqual([answer.status, answer.body], [409, body("not-current")]);
    assert.deepEqual(overviewJobs(instance), jobs);
    assert.deepEqual(rowStates(instance), [[id, "open"]]);
    removeProposals(instance);
  });

  it("answers 409 not-open for a rejected row", async () => {
    const id = proposeGap(instance, "Decided", "rejected");
    const jobs = overviewJobs(instance);
    const answer = await accept(instance, id);

    assert.deepEqual([answer.status, answer.body], [409, body("not-open")]);
    assert.deepEqual(overviewJobs(instance), jobs);
    assert.deepEqual(
      rowStates(instance).map(([, state]) => state),
      ["rejected"],
    );
    removeProposals(instance);
  });
});

describe("Reject of an overview-gap row", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    await pasteTopics(instance, { Declined: ["d1", "d2"] });
    await saveProvider(instance);
  });

  after(() => instance.close());

  it("moves the row to rejected, lists it no more, and never proposes the Topic again", async () => {
    const id = proposeGap(instance, "Declined");

    assert.deepEqual(await reject(instance, id).then(({ status, body: text }) => [status, text]), [
      200,
      JSON.stringify({ state: "rejected" }),
    ]);
    assert.deepEqual(await reject(instance, id).then(({ status, body: text }) => [status, text]), [
      409,
      body("not-open"),
    ]);
    assert.deepEqual((await readPage(instance)).proposals, []);

    await nextSweep(instance);
    moveClaimBack(instance, "overview_proposals");
    await nextSweep(instance);

    assert.deepEqual(
      proposalRows(instance).filter(({ kind }) => kind === "overview-gap"),
      [{ id, kind: "overview-gap", state: "rejected", reason: null }],
    );
  });
});
