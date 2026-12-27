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

const REASON = /and reason, [^.]*?characters, never more than (\d+)/u;

const FAR_FROM_REACHED = {
  "digest title.maxLength": "the instructions ask for a clean title",
  "digest topic.maxLength": "the instructions ask for one broad Topic",
  "digest tags[].maxLength": "the instructions ask for short Tags",
  "digest summary.maxLength": "the instructions ask for two lines",
  "digest keyPoints[].maxLength": "a Key point is a sentence",
  "digest keptComments.maxItems": "the input holds fewer comments",
  "digest keptComments[].maxLength": "an id is copied from the input",
};

const STATED: Readonly<Record<string, RegExp>> = {
  "digest tags.maxItems": /up to (\d+) short Tags/u,
  "digest keyPoints.maxItems": /up to (\d+) concrete Key points/u,
  "topic_overview lines.maxItems": /Return lines: at most (\d+)/u,
  "topic_overview lines[].text.maxLength":
    /each a short plain sentence [^.]*?characters, never more than (\d+)/u,
  "topic_overview lines[].items.maxItems": /ids of the Items it comes from, at most (\d+)/u,
  "related_pick picks.maxItems": /Return picks: at most (\d+)/u,
  "related_pick picks[].reason.maxLength": REASON,
  "proposals merges[].reason.maxLength": REASON,
  "topic_proposals merges[].reason.maxLength": REASON,
  "disagreement_proposals disagreements.maxItems": /Return disagreements: at most (\d+)/u,
  "disagreement_proposals disagreements[].reason.maxLength": REASON,
};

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

function unstatedIn(kind: string, { instructions, schema }: Task): ReadonlyArray<string> {
  return limitsOf(z.toJSONSchema(schema, { io: "input" })).flatMap(([path, max]) => {
    const name = `${kind} ${path}`;
    const stated = STATED[name]?.exec(instructions)?.[1];

    return stated !== undefined && Number(stated) <= max ? [] : [name];
  });
}

it("states every limit of an AI answer in the instructions, because a Provider does not enforce it and one overrun loses the whole answer", () => {
  expect(Object.entries(TASKS).flatMap(([kind, task]) => unstatedIn(kind, task))).toEqual(
    Object.keys(FAR_FROM_REACHED),
  );
});

it.for([
  ["the number of lines", "lines: at most 5", "lines", "lines.maxItems"],
  ["the number of sources", "it comes from, at most 5", "it comes from", "lines[].items.maxItems"],
  ["a higher ceiling", "never more than 250", "never more than 350", "lines[].text.maxLength"],
] as const)("names the field whose limit is lost: %s", ([, stated, changed, field]) => {
  const { instructions, schema } = TASKS.topic_overview;

  expect(instructions).toContain(stated);
  expect(
    unstatedIn("topic_overview", { schema, instructions: instructions.replace(stated, changed) }),
  ).toEqual([`topic_overview ${field}`]);
});
