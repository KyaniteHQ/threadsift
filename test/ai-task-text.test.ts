import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import { sentInputOf } from "./bot-sent-texts.ts";
import { pastDeadline, picksFor, relatedLibrary, saveBot } from "./bot-task-fixtures.ts";
import type { BotLibrary } from "./bot-task-fixtures.ts";
import { answered } from "./bot-task-http.ts";
import { sentRelatedTask, settle, step, taskAfterStart } from "./bot-task-lifecycle.ts";
import { VERIFY_ANSWER, sentVerifyTask, sweptADayPast } from "./grok-bot-provider-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { saveProvider } from "./library-fixtures.ts";
import { intakeTo, sentIntake } from "./x-intake-fixtures.ts";

const LEFT_BY_AN_OLDER_BUILD = "text an older build kept";

function leaveText(instance: Instance, taskId: number): void {
  instance.database.exec(
    "update ai_tasks set inputs = ? where id = ?",
    LEFT_BY_AN_OLDER_BUILD,
    taskId,
  );
}

type Task = Awaited<ReturnType<typeof sentRelatedTask>>;

type Ending = readonly [
  name: string,
  end: (instance: Instance, task: Task, library: BotLibrary) => Promise<void>,
];

const accepted = async (instance: Instance, task: Task, library: BotLibrary): Promise<void> => {
  const answer = { result: picksFor(library.candidates[0]) };

  assert.equal((await answered(instance, task, answer)).status, 204);
};

const reported = async (instance: Instance, task: Task): Promise<void> => {
  assert.equal((await answered(instance, task, { error: "no answer" })).status, 204);
};

const ENDINGS: ReadonlyArray<Ending> = [
  ["the bot answers", accepted],
  [
    "an answer is published whose text an older build kept",
    async (instance, task, library) => {
      await accepted(instance, task, library);
      leaveText(instance, task.id);
      await settle(instance, task.job);
    },
  ],
  ["the bot reports an error", reported],
  [
    "a reported error is charged whose text an older build kept",
    async (instance, task) => {
      await reported(instance, task);
      leaveText(instance, task.id);
      await assert.rejects(step(instance, task.job), /reported an error/u);
    },
  ],
  [
    "its job finds the deadline passed",
    async (instance, task) => {
      pastDeadline(instance, task.id);
      await assert.rejects(step(instance, task.job), /did not answer/u);
    },
  ],
  [
    "the sweep ends it a day after its deadline",
    async (instance) => {
      await sweptADayPast(instance, Date.now() + 24 * 60 * 60 * 1000);
    },
  ],
  ["the owner chooses another Provider", (instance) => saveProvider(instance)],
];

describe("the text of a Grok Bot task", () => {
  let instance: Instance;
  let library: BotLibrary;

  beforeEach(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    await saveBot(instance);
    library = await relatedLibrary(instance);
  });

  afterEach(() => instance.close());

  ENDINGS.forEach(([name, end]) => {
    it(`stays while the bot can answer and goes when ${name}`, async () => {
      const task = await sentRelatedTask(instance, library.source);

      assert.match(sentInputOf(instance, task.id), /Quasar lattice decoder/u);
      await end(instance, task, library);
      assert.equal(sentInputOf(instance, task.id), "");
    });
  });

  it("goes when the send fails", async () => {
    const task = await taskAfterStart(instance, library.source);

    assert.match(sentInputOf(instance, task.id), /Quasar lattice decoder/u);
    await assert.rejects(step(instance, task.job), /send failed/u);
    assert.equal(sentInputOf(instance, task.id), "");
  });

  it("stays when an answer is refused for its credential, its shape or its time", async () => {
    const task = await sentRelatedTask(instance, library.source);
    const text = sentInputOf(instance, task.id);
    const answer = { result: picksFor(library.candidates[0]) };

    assert.equal((await answered(instance, { ...task, token: "tst_wrong" }, answer)).status, 401);
    assert.equal((await answered(instance, task, { result: "no picks" })).status, 400);
    pastDeadline(instance, task.id);
    assert.equal((await answered(instance, task, answer)).status, 409);
    assert.equal(sentInputOf(instance, task.id), text);
  });

  it("goes when the bot answers or reports a test task, which has no job", async () => {
    const answeredTest = await sentVerifyTask(instance);
    const text = sentInputOf(instance, answeredTest.id);

    assert.notEqual(text, "");
    assert.equal((await answered(instance, answeredTest, { result: VERIFY_ANSWER })).status, 204);
    assert.equal(sentInputOf(instance, answeredTest.id), "");

    const reportedTest = await sentVerifyTask(instance);

    assert.equal(sentInputOf(instance, reportedTest.id), text);
    assert.equal((await answered(instance, reportedTest, { error: "no answer" })).status, 204);
    assert.equal(sentInputOf(instance, reportedTest.id), "");
  });

  it("goes when the bot answers an X link", async () => {
    const task = await sentIntake(instance);

    assert.match(sentInputOf(instance, task.id), new RegExp(task.statusId, "u"));
    assert.equal((await intakeTo(instance, task, { unavailable: true })).status, 204);
    assert.equal(sentInputOf(instance, task.id), "");
  });
});
