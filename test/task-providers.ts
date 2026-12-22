import type { TestContext } from "node:test";

import { z } from "zod";

import { botInstance, selectGrokBot } from "./bot-task-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { saveRecordingProvider } from "./sent-prompts.ts";

async function unsetInstance(): Promise<Instance> {
  const instance = await Instance.start({ secretKey: SECRET_KEY });

  await instance.setUp();

  return instance;
}

export type Received = () => ReadonlyArray<string>;

async function chosenModel(instance: Instance, t: TestContext): Promise<Received> {
  const provider = await saveRecordingProvider(instance);

  t.after(() => provider.stop());
  return provider.prompts;
}

async function chosenBot(instance: Instance): Promise<Received> {
  await selectGrokBot(instance);

  return () =>
    instance.database
      .rows(z.object({ text: z.string() }), "select text from sent_texts order by task_id")
      .map(({ text }) => text);
}

export const holdsAny = (texts: ReadonlyArray<string>, words: ReadonlyArray<string>) =>
  texts.some((text) => words.some((word) => text.includes(word)));

export const TASK_PROVIDERS = [
  ["a model Provider", unsetInstance, chosenModel],
  ["the Grok Bot", botInstance, chosenBot],
] as const;
