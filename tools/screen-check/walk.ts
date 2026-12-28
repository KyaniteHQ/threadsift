import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { chromium } from "@playwright/test";
import { z } from "zod";

import { catalogKey } from "../../src/core/contract/catalog-key.ts";
import { seedHardItems, seedPlainItem } from "../sample-instance/hard-items.ts";
import { startInstance } from "../sample-instance/instance.ts";
import type { Instance } from "../sample-instance/instance.ts";
import { buildApp, inScratch } from "../sample-instance/scratch.ts";
import { seededInstance } from "../sample-instance/seeded.ts";
import { plantedSurprises } from "./planted.ts";
import { walkPlan } from "./walk-plan.ts";
import { linesOf, partNamed, walkScreens, widthsNamed } from "./walk-screens.ts";

const ROOT = join(import.meta.dirname, "..", "..");
const PLAIN_NAME = "Home servers";
const PLAIN_TOPIC = { key: catalogKey(PLAIN_NAME), name: PLAIN_NAME };

const TopicsSchema = z.object({ topics: z.array(z.object({ key: z.string(), name: z.string() })) });

const seconds = (from: number) => `${((performance.now() - from) / 1000).toFixed(1)} s`;

const shownTopics = async (instance: Instance) => {
  const { topics } = TopicsSchema.parse(await instance.send("GET", "/api/topics"));
  const [longest] = topics.toSorted((one, other) => other.key.length - one.key.length);

  if (longest === undefined) throw new Error("The seeds hold no Topic to walk.");

  return [PLAIN_TOPIC, longest];
};

const started = performance.now();
const wanted = process.argv.slice(2);
const widths = widthsNamed(wanted);
const part = partNamed(wanted);

buildApp(ROOT);

await inScratch("threadsift-walk-", async (scratch, held) => {
  const another = (name: string) => {
    const folder = join(scratch, name);

    mkdirSync(folder);

    return startInstance(ROOT, folder, held);
  };
  const [{ ids, instance }, plain, empty] = await Promise.all([
    seededInstance(ROOT, scratch, held),
    another("plain"),
    another("empty"),
  ]);
  const hard = await seedHardItems(instance);

  await seedPlainItem(plain);
  process.stdout.write(`Seeded three Instances after ${seconds(started)}.\n`);

  const plan = walkPlan({
    full: instance,
    ids: { ...ids, ...hard },
    topics: await shownTopics(instance),
    plain,
    plainTopic: PLAIN_TOPIC,
    empty,
    widths,
    part,
  });
  const browser = held.own(
    await chromium.launch({
      ignoreDefaultArgs: ["--hide-scrollbars"],
      args: ["--disable-frame-rate-limit", "--disable-gpu", "--disable-gpu-vsync"],
    }),
    "browser",
    (running) => running.close(),
  );
  const problems = linesOf(await walkScreens(browser, plan)).concat(
    part.at === part.of ? await plantedSurprises(browser, plan.atOnce) : [],
  );

  for (const problem of problems) process.stderr.write(`${problem}\n`);

  process.stdout.write(
    `Part ${String(part.at)} of ${String(part.of)} of the walk over ${String(plan.screens.length)} screens found ${String(problems.length)} problems after ${seconds(started)}.\n`,
  );
  process.exitCode = problems.length > 0 ? 1 : 0;
});
