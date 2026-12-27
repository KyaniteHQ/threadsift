import { expect, it } from "vitest";
import { z } from "zod";

import type { BOT_TASK_KINDS } from "../src/core/compose/bot-kinds.ts";
import { DIGEST_TASK } from "../src/features/digest/core/digest-task.ts";
import { relatedPickTask } from "../src/features/related/core/related-task.ts";
import { disagreementTask } from "../src/features/wiki/core/disagreement-task.ts";
import { proposalsTask } from "../src/features/wiki/core/proposal-task.ts";
import { topicOverviewTask } from "../src/features/wiki/core/topic-overview-task.ts";

interface Task {
  readonly instructions: string;
  readonly schema: z.ZodType;
}

const TASKS: Readonly<Record<keyof typeof BOT_TASK_KINDS.work, Task>> = {
  digest: DIGEST_TASK,
  topic_overview: topicOverviewTask({ citable: [], mustChange: false }),
  related_pick: relatedPickTask([]),
  proposals: proposalsTask("tag-merge", { newestId: 0, names: [] }),
  topic_proposals: proposalsTask("topic-merge", { newestId: 0, names: [] }),
  disagreement_proposals: disagreementTask([]),
};

const FAR_FROM_REACHED = {
  "digest title.maxLength": "the instructions ask for a clean title",
  "digest topic.maxLength": "the instructions ask for one broad Topic",
  "digest tags[].maxLength": "the instructions ask for short Tags",
  "digest summary.maxLength": "the instructions ask for two lines",
  "digest keyPoints[].maxLength": "a Key point is a sentence",
  "digest keptComments.maxItems": "the input holds fewer comments",
  "digest keptComments[].maxLength": "an id is copied from the input",
};

const CLOSE_BELOW = 0.6;

const LimitedSchema = z.looseObject({
  maxLength: z.number().optional(),
  maxItems: z.number().optional(),
  properties: z.record(z.string(), z.unknown()).default({}),
  items: z.unknown().optional(),
});

function limitsOf(shape: unknown, path = ""): ReadonlyArray<readonly [name: string, max: number]> {
  const { maxLength, maxItems, properties, items } = LimitedSchema.parse(shape ?? {});

  return [
    ...(maxLength === undefined ? [] : [[`${path}.maxLength`, maxLength] as const]),
    ...(maxItems === undefined ? [] : [[`${path}.maxItems`, maxItems] as const]),
    ...Object.entries(properties).flatMap(([name, inner]) =>
      limitsOf(inner, path === "" ? name : `${path}.${name}`),
    ),
    ...(items === undefined ? [] : limitsOf(items, `${path}[]`)),
  ];
}

function numbersIn(instructions: string): ReadonlyArray<number> {
  return Array.from(instructions.matchAll(/\d[\d,]*/gu), ([digits]) =>
    Number(digits.replaceAll(",", "")),
  );
}

it("states every limit of an AI answer in the instructions, because a Provider does not enforce it and one overrun loses the whole answer", () => {
  const unstated = Object.entries(TASKS).flatMap(([kind, { instructions, schema }]) => {
    const stated = numbersIn(instructions);

    return limitsOf(z.toJSONSchema(schema, { io: "input" }))
      .filter(([, max]) => !stated.some((each) => each <= max && each >= max * CLOSE_BELOW))
      .map(([name]) => `${kind} ${name}`);
  });

  expect(unstated).toEqual(Object.keys(FAR_FROM_REACHED));
});
