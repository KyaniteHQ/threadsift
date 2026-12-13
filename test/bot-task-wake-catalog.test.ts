import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { topicOverviewKind } from "../src/features/wiki/core/topic-overview-kind.ts";
import { accept, propose } from "./accept-fixtures.ts";
import { jobRow, openJobOf, selectGrokBot, sentTask, taskRow } from "./bot-kinds-fixtures.ts";
import { applied } from "./bot-task-lifecycle.ts";
import {
  endsStale,
  inInstance,
  outlivesClaimWhileDigestWaits,
  takenOver,
  waitingOn,
  waitsForBot,
} from "./bot-wait-fixtures.ts";
import { replaceDigest, seedDigested, seedTopics } from "./disagreement-fixtures.ts";
import type { Instance } from "./instance.ts";
import { paste, until } from "./library-fixtures.ts";
import { proposeTopics } from "./topic-accept-fixtures.ts";

const tagItems = (instance: Instance, name: string): number =>
  instance.database.count(
    "select count(*) as n from item_tags join tags on tags.id = item_tags.tag_id where tags.name = ?",
    name,
  );

async function lateAnswerWhileTaskWaits(instance: Instance, topic: number) {
  const base = topic * 100;
  const member = base + 1;
  const joining = base + 2;
  const left = base + 3;
  const owner = base + 4;

  seedDigested(instance, [
    { id: member, topic },
    { id: joining, topic: null },
    { id: left, topic: null },
    { id: owner, topic },
  ]);
  instance.database.exec(
    "insert into topic_pages (topic_id, overview, revision, built_from, updated_at) values (?, 'Covers lattices.', 1, json_array(json_object('item', ?, 'digest', ?), json_object('item', ?, 'digest', ?), json_object('item', ?, 'digest', ?)), 1)",
    topic,
    member,
    member,
    left,
    left,
    owner,
    owner,
  );

  const keeper = await openJobOf(instance, { kind: "topic_overview", itemId: owner });
  const kept = await topicOverviewKind.attempt(instance.core, keeper);

  outlivesClaimWhileDigestWaits(instance, keeper);
  instance.database.exec("update items set topic_id = ? where id = ?", topic, joining);

  const sent = await sentTask(
    instance,
    await openJobOf(instance, { kind: "topic_overview", itemId: member }),
  );

  await waitingOn(instance, sent.job);

  return { keeper, kept, sent };
}

describe("a library write that moves the input of a job waiting on the Grok Bot makes that job due", () => {
  it("retiring a sent Tag that no Item carries any more ends the stale task of the waiting Proposals job", () =>
    inInstance(async (instance) => {
      const carrier = await paste(instance, "llm", { title: "LLM notes", tags: ["llm"] });

      await paste(instance, "llms", { title: "LLMs", tags: ["llms"] });

      const owner = await paste(instance, "games", { title: "Games", tags: ["games"] });
      const sent = await sentTask(
        instance,
        await openJobOf(instance, { kind: "proposals", itemId: owner }),
      );

      await waitingOn(instance, sent.job);
      await paste(instance, "llm", { title: "LLM notes", tags: ["language models"] });
      await until(
        "the Tag llm has lost its last Item",
        () => tagItems(instance, "llm"),
        (count) => count === 0,
      );
      await until(
        "the Proposals job waits on its task again",
        () => jobRow(instance, sent.job.id),
        waitsForBot,
      );
      assert.notEqual(carrier, owner);

      const answer = await accept(instance, propose(instance, ["llm", "llms"]));

      assert.ok(answer.status < 300, answer.body);
      await endsStale(instance, sent.id);
    }));

  it("retiring a sent Topic ends the stale task of the waiting Topic proposals job", () =>
    inInstance(async (instance) => {
      await paste(instance, "llm", { title: "LLM notes", topic: "LLM" });
      await paste(instance, "llms", { title: "LLMs", topic: "LLMs" });

      const owner = await paste(instance, "games", { title: "Games", topic: "Games" });
      const sent = await sentTask(
        instance,
        await openJobOf(instance, { kind: "topic_proposals", itemId: owner }),
      );

      await waitingOn(instance, sent.job);

      const answer = await accept(instance, proposeTopics(instance, ["LLM", "LLMs"]));

      assert.ok(answer.status < 300, answer.body);
      await endsStale(instance, sent.id);
    }));

  it("a new Digest of an Item in a sent Topic ends the stale task of the waiting disagreement check", () =>
    inInstance(async (instance) => {
      seedTopics(instance, { 1: "Alpha" });
      seedDigested(instance, [
        { id: 201, topic: 1 },
        { id: 202, topic: 1 },
      ]);

      const sent = await sentTask(
        instance,
        await openJobOf(instance, { kind: "disagreement_proposals", itemId: 201 }),
      );

      await waitingOn(instance, sent.job);
      await replaceDigest(instance, 202, { topic: "Alpha", title: "Title 202, revised" });
      await endsStale(instance, sent.id);
    }));

  it("a Topic page another overview job stores ends the stale task of the overview job waiting on the same Topic", () =>
    inInstance(async (instance) => {
      seedTopics(instance, { 1: "Alpha", 2: "Beta" });
      await selectGrokBot(instance);

      const superseded = await lateAnswerWhileTaskWaits(instance, 2);
      await takenOver(instance, superseded.keeper);
      await applied(instance, superseded.keeper, superseded.kept);

      assert.equal(
        instance.database.count("select revision as n from topic_pages where topic_id = 2"),
        1,
      );
      assert.equal(taskRow(instance, superseded.sent.id).state, "running");

      const late = await lateAnswerWhileTaskWaits(instance, 1);
      await applied(instance, late.keeper, late.kept);
      await endsStale(instance, late.sent.id);
    }));
});
