import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { promptsOf, runWeek, seedDigested, seedTopics, sentOf } from "./disagreement-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { saveRecordingProvider } from "./sent-prompts.ts";
import type { PromptRecorder } from "./sent-prompts.ts";

const CAP = 14_000;

const LONG = "x".repeat(1200);

describe("one weekly call holds at most 14,000 bytes of Topics", () => {
  let instance: Instance;
  let provider: PromptRecorder;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    seedTopics(instance, { 1: "Long", 2: "Second", 3: "Small" });
    seedDigested(instance, [
      ...Array.from({ length: 12 }, (_, at) => ({
        id: 20 + at,
        topic: 1,
        savedAt: 200 + at,
        summary: LONG,
      })),
      { id: 1, topic: 2, savedAt: 100, summary: LONG },
      { id: 2, topic: 2, savedAt: 101, summary: LONG },
      { id: 3, topic: 3, savedAt: 50, summary: "Short." },
      { id: 4, topic: 3, savedAt: 51, summary: "Short." },
    ]);
    provider = await saveRecordingProvider(instance);
    await runWeek(instance);
  });

  after(async () => {
    try {
      await instance.close();
    } finally {
      await provider.stop();
    }
  });

  it("drops the oldest Items of a Topic that does not fit, keeps the newest, and stays within the cap with no room for one more Item", () => {
    const [sent] = sentOf(provider);
    const [prompt = ""] = promptsOf(provider);
    const long = sent?.topics.find(({ name }) => name === "Long");
    const ids = long?.items.map(({ id }) => id) ?? [];

    assert.ok(ids.length >= 2 && ids.length < 12);
    assert.deepEqual(
      ids,
      Array.from({ length: ids.length }, (_, at) => 31 - at),
    );
    assert.ok(Buffer.byteLength(prompt) <= CAP);
    assert.ok(Buffer.byteLength(prompt) > CAP - 1400);
  });

  it("skips a Topic that cannot fit 2 more Items, sends a later Topic that does fit, and keeps the Topics in newest-Digest order", () => {
    const [sent] = sentOf(provider);

    assert.deepEqual(
      sent?.topics.map(({ name }) => name),
      ["Long", "Small"],
    );
  });
});

describe("one weekly call counts the bytes of the text and not its characters", () => {
  let instance: Instance;
  let provider: PromptRecorder;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    seedTopics(instance, { 1: "Wide" });
    seedDigested(
      instance,
      Array.from({ length: 6 }, (_, at) => ({
        id: at + 1,
        topic: 1,
        savedAt: at + 1,
        summary: "語".repeat(1000),
      })),
    );
    provider = await saveRecordingProvider(instance);
    await runWeek(instance);
  });

  after(async () => {
    try {
      await instance.close();
    } finally {
      await provider.stop();
    }
  });

  it("keeps a Topic of 3-byte characters within 14,000 bytes", () => {
    const [prompt = ""] = promptsOf(provider);
    const [sent] = sentOf(provider);

    assert.ok(Buffer.byteLength(prompt) <= CAP);
    assert.ok(prompt.length < CAP);
    assert.deepEqual(
      sent?.topics[0]?.items.map(({ id }) => id),
      [6, 5, 4, 3],
    );
  });
});

describe("a Topic after many Topics that cannot fit is still sent", () => {
  const SKIPPED_TOPICS = 151;

  let instance: Instance;
  let provider: PromptRecorder;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    seedTopics(instance, {
      1: "Later",
      ...Object.fromEntries(
        Array.from({ length: SKIPPED_TOPICS }, (_, at) => [at + 2, `Too wide ${String(at)}`]),
      ),
    });
    seedDigested(instance, [
      { id: 1, topic: 1, savedAt: 1 },
      { id: 2, topic: 1, savedAt: 2 },
      ...Array.from({ length: SKIPPED_TOPICS }, (_, at) => [
        { id: 10 + at * 2, topic: at + 2, savedAt: 1000 + at, summary: "x".repeat(7000) },
        { id: 11 + at * 2, topic: at + 2, savedAt: 1000 + at, summary: "x".repeat(7000) },
      ]).flat(),
    ]);
    provider = await saveRecordingProvider(instance);
    await runWeek(instance);
  });

  after(async () => {
    try {
      await instance.close();
    } finally {
      await provider.stop();
    }
  });

  it("sends the Topic that fits after 151 Topics whose 2 Items each exceed the cap", () => {
    assert.deepEqual(
      sentOf(provider).flatMap(({ topics }) => topics.map(({ name }) => name)),
      ["Later"],
    );
  });
});
