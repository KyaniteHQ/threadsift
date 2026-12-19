import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { accept } from "./accept-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { saveProvider } from "./library-fixtures.ts";
import { lockedWriter } from "./locked-writer.ts";
import {
  body,
  failureOf,
  gapRows,
  jobTopics,
  overviewJobStatement,
  overviewJobs,
  pasteTopics,
  proposeGap,
  queueOverview,
  rowStates,
  storePage,
} from "./overview-gap-fixtures.ts";
import { removeProposals } from "./proposal-seed.ts";

describe("Accept of an overview-gap row starts the run for the Topic as it is when the call is made", () => {
  let instance: Instance;
  let made: Readonly<Record<string, ReadonlyArray<number>>>;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    made = await pasteTopics(instance, {
      Elsewhere: ["e1"],
      Moving: ["m1", "m2"],
      Arrival: ["r1"],
      Origin: ["o1"],
      Queueing: ["q1", "q2"],
      "Single call": ["s1", "s2"],
    });
    await saveProvider(instance);
  });

  after(() => instance.close());

  const moveTo = (itemId: number, topic: string) => {
    instance.database.exec(
      "update items set topic_id = (select id from topics where name = ?) where id = ?",
      topic,
      itemId,
    );
  };

  it("starts the run for the Topic when its newest Item moved to another Topic, and opens none for the other Topic", async () => {
    const [, newest] = made["Moving"] ?? [];

    assert.ok(newest !== undefined);

    const id = proposeGap(instance, "Moving");

    moveTo(newest, "Elsewhere");

    const answer = await accept(instance, id);

    assert.equal(answer.status, 200);
    assert.deepEqual(jobTopics(instance), ["Moving"]);
    assert.deepEqual(gapRows(instance), []);
  });

  it("starts a run for the Topic when its newest Item arrived with a run still open for its old Topic, and leaves that run on the old Topic", async () => {
    const [arriving] = made["Origin"] ?? [];

    assert.ok(arriving !== undefined);
    queueOverview(instance, arriving);
    instance.database.exec(
      "update items set topic_id = (select id from topics where name = 'Arrival'), saved_at = 9999999999999 where id = ?",
      arriving,
    );

    const id = proposeGap(instance, "Arrival");
    const answer = await accept(instance, id);

    assert.equal(answer.status, 200);
    assert.deepEqual(jobTopics(instance).slice(-2), ["Origin", "Arrival"]);
    assert.deepEqual(gapRows(instance), []);
  });

  it("answers not-current when a run of the Topic is queued after the row was read", async () => {
    const [first] = made["Queueing"] ?? [];

    assert.ok(first !== undefined);

    const id = proposeGap(instance, "Queueing");
    const jobs = overviewJobs(instance);
    const writer = await lockedWriter(instance, [overviewJobStatement(first)]);
    const answer = await accept(instance, id);

    await writer.committed;
    assert.deepEqual([answer.status, answer.body], [409, body("not-current")]);
    assert.equal(overviewJobs(instance).length, jobs.length + 1);
    assert.deepEqual(rowStates(instance).at(-1), [id, "open"]);
    removeProposals(instance);
  });

  it("clears the failure marker, starts one run for the Topic and deletes the row", async () => {
    storePage(instance, "Single call", { builtFrom: [], failure: "gave-up" });

    const id = proposeGap(instance, "Single call");
    const topics = jobTopics(instance);
    const answer = await accept(instance, id);

    assert.equal(answer.status, 200);
    assert.deepEqual(jobTopics(instance), [...topics, "Single call"]);
    assert.equal(failureOf(instance, "Single call"), null);
    assert.deepEqual(
      gapRows(instance).filter((row) => row.id === id),
      [],
    );
  });
});
