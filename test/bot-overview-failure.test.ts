import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { exhaust } from "../src/core/compose/job-finish.ts";
import { HANDLERS } from "../src/core/compose/job-handlers.ts";
import { executeClaimed } from "../src/core/compose/jobs.ts";
import { caseOf } from "./bot-kinds-cases.ts";
import { botInstance, openJobOf, sentTask } from "./bot-kinds-fixtures.ts";
import { openJobOfKind } from "./bot-task-fixtures.ts";
import { taskRow, topicFailures } from "./bot-task-rows.ts";
import { seedTopics } from "./disagreement-fixtures.ts";
import type { Instance } from "./instance.ts";

const THIRD_SEND = 2;

describe("a Topic overview that gave up after the third unanswered send marks the Topic it asked about", () => {
  let instance: Instance;

  before(async () => {
    instance = await botInstance();
    await caseOf("topic_overview").library(instance);
    seedTopics(instance, { 2: "Beta" });
  });

  after(() => instance.close());

  it("writes the marker on the job's Topic while an Item that was in it sits in another Topic", async () => {
    const opened = await openJobOf(instance, {
      kind: "topic_overview",
      itemId: 101,
      attempts: THIRD_SEND,
    });

    instance.database.exec("update items set topic_id = 2 where id = 101");
    const earlier = await sentTask(instance, opened);

    instance.database.exec("update items set topic_id = 1 where id = 101");
    await executeClaimed(instance.core, earlier.job);

    const { job, ...sent } = await sentTask(instance, opened);

    instance.database.exec("update items set topic_id = 2 where id = 101");

    await exhaust(instance.core, job, HANDLERS.topic_overview, THIRD_SEND + 1);

    assert.deepEqual(topicFailures(instance), [{ topic_id: 1, failure: "gave-up" }]);
    assert.equal(taskRow(instance, sent.id).state, "failed");
  });

  it("marks the Topic the job was opened for when the job never sent a bot task", async () => {
    instance.database.exec("delete from topic_pages");
    instance.database.exec("update items set topic_id = 1 where id = 101");

    const job = await openJobOf(instance, {
      kind: "topic_overview",
      itemId: 102,
      attempts: THIRD_SEND,
    });

    instance.database.exec("update items set topic_id = 2 where id = 102");

    await exhaust(instance.core, job, HANDLERS.topic_overview, THIRD_SEND + 1);

    assert.deepEqual(topicFailures(instance), [{ topic_id: 1, failure: "gave-up" }]);

    instance.database.exec("delete from topic_pages");
    instance.database.exec(
      "insert into topic_pages (topic_id, overview, revision, built_from, updated_at) select 1, 'Covers every Item', 3, json_group_array(json_object('item', member.id, 'digest', kept.task_id)), 1 from items as member join digests as kept on kept.item_id = member.id where member.topic_id = 1",
    );

    const covered = await openJobOf(instance, {
      kind: "topic_overview",
      itemId: 101,
      attempts: THIRD_SEND,
    });

    await exhaust(instance.core, covered, HANDLERS.topic_overview, THIRD_SEND + 1);

    assert.deepEqual(topicFailures(instance), [{ topic_id: 1, failure: null }]);
  });

  it("queues no job of an Item in its Topic when it closes", async (t) => {
    instance.database.exec("update items set topic_id = 1 where id = 101");

    const job = await openJobOf(instance, {
      kind: "topic_overview",
      itemId: 101,
      attempts: THIRD_SEND,
    });
    const digest = await openJobOfKind(instance, { kind: "digest", itemId: 101 });
    const queued = t.mock.method(instance.core.jobs, "enqueue");

    await exhaust(instance.core, job, HANDLERS.topic_overview, THIRD_SEND + 1);

    assert.deepEqual(
      queued.mock.calls.flatMap(({ arguments: [ids] }) => ids).filter((id) => id === digest.id),
      [],
    );
    instance.database.exec("update jobs set state = 'done', claim_expires = null");
  });

  it("leaves a page that a newer overview stored since the task was sent unmarked", async () => {
    instance.database.exec("delete from topic_pages");
    instance.database.exec("update items set topic_id = 1 where id = 101");

    const opened = await openJobOf(instance, {
      kind: "topic_overview",
      itemId: 101,
      attempts: THIRD_SEND,
    });
    const { job } = await sentTask(instance, opened);

    instance.database.exec(
      "insert into topic_pages (topic_id, overview, revision, built_from, updated_at) values (1, 'Newer text', 3, '[]', 1)",
    );

    await exhaust(instance.core, job, HANDLERS.topic_overview, THIRD_SEND + 1);

    assert.deepEqual(topicFailures(instance), [{ topic_id: 1, failure: null }]);
  });
});
