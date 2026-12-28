import { join } from "node:path";

import { chromium } from "@playwright/test";
import { z } from "zod";

import { catalogKey } from "../../src/core/contract/catalog-key.ts";
import { itemPath } from "../../src/core/contract/item-path.ts";
import { seedHardItems } from "../sample-instance/hard-items.ts";
import type { Instance } from "../sample-instance/instance.ts";
import { buildApp, inScratch } from "../sample-instance/scratch.ts";
import { seededInstance } from "../sample-instance/seeded.ts";
import { sequence } from "../sample-instance/sequence.ts";
import { signedOutFaults } from "./act-flow.ts";
import { loadFaults } from "./act-load.ts";
import { panelFaults } from "./act-panels.ts";
import { drawnSurprises, pressSurprises } from "./act-planted.ts";
import { pressFaults } from "./act-press.ts";
import { RIGHT_TO_LEFT, seedRightToLeft } from "./act-seed.ts";
import { restoringRoutes } from "./act-stage.ts";
import type { Crew } from "./act-stage.ts";
import { walkPlan } from "./walk-plan.ts";
import { linesOf, partNamed, Turns } from "./walk-screens.ts";
import type { WalkScreen } from "./walk-screens.ts";
import type { Finding } from "./walk-visit.ts";

const ROOT = join(import.meta.dirname, "..", "..");
const AT_ONCE = 6;
const PRESS_PARTS = 2;
const LEFT_OUT = new Set(["library-empty", "topic-without-overview"]);

const TopicsSchema = z.object({ topics: z.array(z.object({ key: z.string(), name: z.string() })) });

async function screensOf(
  instance: Instance,
  ids: Readonly<Record<string, number>>,
  rightToLeft: number,
): Promise<ReadonlyArray<WalkScreen>> {
  const { topics } = TopicsSchema.parse(await instance.send("GET", "/api/topics"));
  const key = catalogKey(RIGHT_TO_LEFT.topic);
  const hebrew = topics.find((topic) => topic.key === key);
  const other = topics.find((topic) => topic.key !== key);

  if (hebrew === undefined || other === undefined) {
    throw new Error("The seeds hold no Topic to walk.");
  }

  const { screens } = walkPlan({
    full: instance,
    plain: instance,
    empty: instance,
    ids,
    topics: [hebrew, other],
    plainTopic: other,
    widths: ["desktop"],
    part: { at: 1, of: 1 },
  });
  const walked = screens.filter(({ name }) => !LEFT_OUT.has(name));
  const item = walked.find(({ name }) => name.startsWith("item-"));

  if (item === undefined) throw new Error("The walk plan names no Item screen.");

  return [...walked, { ...item, name: "item-right-to-left", path: itemPath(rightToLeft) }];
}

async function pressedFaults(crew: Crew, half: number): Promise<ReadonlyArray<Finding>> {
  const own = crew.screens.filter((_screen, index) => index % PRESS_PARTS === half);
  const { findings, kept, signOuts } = await pressFaults(crew, own);

  return [...findings, ...(await signedOutFaults(crew, signOuts, kept))];
}

async function drawnFaults(crew: Crew): Promise<ReadonlyArray<Finding>> {
  const { findings } = await loadFaults(crew);

  return [...findings, ...(await panelFaults(crew))];
}

const unseen = (surprises: ReadonlyArray<string>): ReadonlyArray<Finding> =>
  surprises.map((what) => ({ rule: "planted", at: "every screen", what }));

async function partFaults(crew: Crew, at: number): Promise<ReadonlyArray<Finding>> {
  if (at <= PRESS_PARTS) {
    const [own, planted] = await Promise.all([
      pressedFaults(crew, at - 1),
      at === PRESS_PARTS ? pressSurprises(crew) : [],
    ]);

    return [...own, ...unseen(planted)];
  }

  const [own, planted] = await Promise.all([drawnFaults(crew), drawnSurprises(crew)]);

  return [...own, ...unseen(planted)];
}

const seconds = (from: number) => `${((performance.now() - from) / 1000).toFixed(1)} s`;

const started = performance.now();
const part = partNamed(process.argv.slice(2));

const PARTS = Array.from({ length: PRESS_PARTS + 1 }, (_part, index) => index + 1);

if (part.of !== 1 && part.of !== PARTS.length) {
  throw new Error(`The action walk runs whole or in ${String(PARTS.length)} parts.`);
}

buildApp(ROOT);

await inScratch("threadsift-actions-", async (scratch, held) => {
  const { ids, instance } = await seededInstance(ROOT, scratch, held);
  const hard = await seedHardItems(instance);
  const rightToLeft = await seedRightToLeft(instance);
  const screens = await screensOf(instance, { ...ids, ...hard }, rightToLeft);
  const restoring = await restoringRoutes(instance);
  const browser = held.own(
    await chromium.launch({
      ignoreDefaultArgs: ["--hide-scrollbars"],
      args: ["--disable-frame-rate-limit", "--disable-gpu", "--disable-gpu-vsync"],
    }),
    "browser",
    (running) => running.close(),
  );
  const { looks } = walkPlan({
    full: instance,
    plain: instance,
    empty: instance,
    ids: { ...ids, ...hard },
    topics: [],
    plainTopic: { key: "", name: "" },
    widths: ["desktop"],
    part,
  });
  const crew: Crew = { browser, turns: new Turns(AT_ONCE), looks, restoring, screens };

  process.stdout.write(`Seeded after ${seconds(started)}.\n`);

  await sequence(part.of === 1 ? PARTS : [part.at], async (at) => {
    const problems = linesOf(await partFaults(crew, at));

    for (const problem of problems) process.stderr.write(`${problem}\n`);

    process.stdout.write(
      `Part ${String(at)} of ${String(PARTS.length)} found ${String(problems.length)} problems after ${seconds(started)}.\n`,
    );
    if (problems.length > 0) process.exitCode = 1;
  });
});
