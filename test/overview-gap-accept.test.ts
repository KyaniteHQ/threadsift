import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { accept } from "./accept-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { saveProvider, until } from "./library-fixtures.ts";
import { proposalRows } from "./lost-highlight-fixtures.ts";
import {
  body,
  failureOf,
  gapRows,
  jobTopics,
  overviewJobs,
  pasteTopics,
  proposeGap,
  rowStates,
  storePage,
} from "./overview-gap-fixtures.ts";
import { removeProposals } from "./proposal-seed.ts";

describe("Accept of an overview-gap row", () => {
  let instance: Instance;
  let made: Readonly<Record<string, ReadonlyArray<number>>>;

  beforeAll(async () => {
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

  afterAll(() => instance.close());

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
});
