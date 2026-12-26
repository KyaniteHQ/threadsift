import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";
import { z } from "zod";

import { TopicPageSchema } from "../src/core/contract/topic-overview-contract.ts";
import { accept } from "./accept-fixtures.ts";
import { chatModel } from "./chat-model.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { saveProvider, until } from "./library-fixtures.ts";
import type { Listening } from "./loopback-server.ts";
import { gapRows, pasteTopics, proposeGap, storePage } from "./overview-gap-fixtures.ts";
import { seedTopicItems } from "./pin-fixtures.ts";
import { proposeTopics, topicId } from "./topic-accept-fixtures.ts";
import { nextSweep } from "./weekly-claim-fixtures.ts";

const SentSchema = z.object({ topic: z.string(), added: z.array(z.object({ id: z.number() })) });

describe("the overview of a Topic", () => {
  let instance: Instance;
  let model: Listening;
  let asked: Array<Readonly<{ topic: string; added: ReadonlyArray<number> }>>;

  beforeEach(async () => {
    asked = [];
    model = await chatModel(({ input }) => {
      const { topic, added } = SentSchema.parse(JSON.parse(input));
      const ids = added.map(({ id }) => id);

      asked.push({ topic, added: ids });

      return { lines: [{ text: "What the Items say.", items: ids.slice(0, 1) }], unchanged: false };
    });
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterEach(async () => {
    await instance.close();
    await model.stop();
  });

  const overviewOf = async (key: string) =>
    (await instance.read("GET", `/api/topics/${key}`, TopicPageSchema)).overview;

  const written = async (key: string) => {
    assert.equal((await instance.send("POST", `/api/topics/${key}/overview`)).status, 202);

    return until(
      "the overview is written",
      () => overviewOf(key),
      ({ state }) => state === "idle",
    );
  };

  it("sends every Item to the model again after its text was cleared", async () => {
    await pasteTopics(instance, { Large: ["first"] });
    seedTopicItems(instance, { topicId: topicId(instance, "Large"), from: 1000, items: 45 });
    storePage(instance, "Large", { builtFrom: "all", overview: null });
    await saveProvider(instance, `${model.url}/v1`);

    assert.equal((await written("large")).builtFrom, 46);
    assert.equal(new Set(asked.flatMap(({ added }) => added)).size, 46);
  });

  it("drops the lines whose every source left the Topic, without a model", async () => {
    const { Kept: [kept = 0, moved = 0] = [] } = await pasteTopics(instance, {
      Kept: ["kept", "moved"],
      Other: ["other"],
    });

    storePage(instance, "Kept", {
      builtFrom: "all",
      overview: `Stays [${String(kept)}]\nGoes [${String(moved)}]\nShared [${String(kept)}][${String(moved)}]`,
    });
    instance.database.exec(
      "update items set topic_id = ? where id = ?",
      topicId(instance, "Other"),
      moved,
    );
    await saveProvider(instance, `${model.url}/v1`);
    asked = [];

    const { text } = await written("kept");

    assert.equal(text, `Stays [${String(kept)}]\nShared [${String(kept)}]`);
    assert.ok(asked.every(({ topic }) => topic !== "Kept"));
  });

  it("covers the Items that a Topic merge moved in", async () => {
    const { Loser: [moved] = [] } = await pasteTopics(instance, {
      Loser: ["loser"],
      Survivor: ["survivor"],
    });

    storePage(instance, "Loser", { builtFrom: "all" });
    storePage(instance, "Survivor", { builtFrom: "all" });
    await saveProvider(instance, `${model.url}/v1`);

    const decided = await accept(instance, proposeTopics(instance, ["Loser", "Survivor"]));

    assert.equal(decided.status, 200);
    await until(
      "the overview covers both Items",
      () => overviewOf("survivor"),
      ({ builtFrom }) => builtFrom === 2,
    );
    assert.deepEqual(asked, [{ topic: "Survivor", added: [moved] }]);
  });

  it("closes an open Proposal in the weekly check when the overview has caught up, and leaves the others", async () => {
    await pasteTopics(instance, { Behind: ["behind"], Current: ["current"] });
    proposeGap(instance, "Behind");
    proposeGap(instance, "Current");
    storePage(instance, "Current", { builtFrom: "all" });
    await saveProvider(instance);
    instance.database.exec("update jobs set state = 'done', claim_expires = null");
    await nextSweep(instance);

    assert.deepEqual(
      gapRows(instance).map(({ topic_id, state }) => [topic_id, state]),
      [[topicId(instance, "Behind"), "open"]],
    );
  });
});
