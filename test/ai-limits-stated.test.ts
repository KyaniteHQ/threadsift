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

const BOUND =
  /(?<!\b(?:about|around|roughly|nearly|least|minimum of)\s+)\b(?<max>\d+)\b(?<after>(?:\s+[\p{L}-]+){0,4})/giu;

const LETTERS = /\bcharacters?\b/iu;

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

function mentionsOf(field: string, instructions: string): ReadonlyArray<number> {
  const words = field.replaceAll(/(?=[A-Z])/gu, " ").toLowerCase();

  const spellings = [
    new RegExp(String.raw`\b${field}\b`, "gu"),
    new RegExp(String.raw`\b${words}\b`, "giu"),
    new RegExp(String.raw`\b${words.split(" ").at(-1) ?? words}\b`, "giu"),
  ];

  return (
    spellings
      .map((spelling) => Array.from(instructions.matchAll(spelling), ({ index }) => index))
      .find((places) => places.length > 0) ?? []
  );
}

function fieldsOf(path: string): Array<string> {
  return path.split(".").map((part) => part.replaceAll("[]", ""));
}

function boundsIn(instructions: string, fields: ReadonlySet<string>) {
  const mentions = [...fields]
    .flatMap((field) => mentionsOf(field, instructions).map((at) => ({ field, at })))
    .toSorted((one, other) => one.at - other.at);

  return Array.from(instructions.matchAll(BOUND), ({ index, groups }) => {
    const { max = "", after = "" } = groups ?? {};
    const end = index + max.length + after.length;
    const before = mentions.findLast(({ at }) => at < index);
    const named = mentions.find(({ at }) => at > index && at < end);
    const from = named === undefined ? (before?.at ?? 0) : index;
    const said = instructions.slice(from, end).split(/[.;:]/u).at(-1) ?? "";

    return {
      field: (named ?? before)?.field,
      max: Number(max),
      unit: LETTERS.test(said) ? "maxLength" : "maxItems",
    };
  });
}

function unstatedIn(kind: string, { instructions, schema }: Task): ReadonlyArray<string> {
  const limits = limitsOf(z.toJSONSchema(schema, { io: "input" }));
  const bounds = boundsIn(
    instructions,
    new Set(limits.flatMap(([path]) => fieldsOf(path).slice(0, -1))),
  );

  return limits.flatMap(([path, max]) => {
    const names = fieldsOf(path);
    const unit = names.pop();
    const field = names.findLast((name) => mentionsOf(name, instructions).length > 0);
    const stated = bounds.some(
      (bound) => bound.field === field && bound.unit === unit && bound.max <= max,
    );

    return stated ? [] : [`${kind} ${path}`];
  });
}

it("states every limit of an AI answer in the instructions, because a Provider does not enforce it and one overrun loses the whole answer", () => {
  const unstated = Object.entries(TASKS).flatMap(([kind, task]) => unstatedIn(kind, task));

  expect(unstated.filter((limit) => !Object.hasOwn(FAR_FROM_REACHED, limit))).toEqual([]);
  expect(Object.keys(FAR_FROM_REACHED).filter((limit) => !unstated.includes(limit))).toEqual([]);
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

it.for([
  ["and label, at most 40 characters, that names the link", []],
  ["and shortLabel (40 characters or fewer)", []],
  ["and a short label of no more than 40 characters", []],
  ["and shortLabel, a name of about 40 characters", ["pick picks[].shortLabel.maxLength"]],
  ["and shortLabel, at most 60 characters", ["pick picks[].shortLabel.maxLength"]],
  ["and shortLabel", ["pick picks[].shortLabel.maxLength"]],
] as const)(
  "reads the limit of a new field from the sentence that names it: %s",
  ([text, unstated]) => {
    const schema = z.object({
      picks: z
        .array(z.object({ reason: z.string().max(160), shortLabel: z.string().max(40) }))
        .max(5),
    });

    const instructions = `Return up to 5 picks, each with reason, never more than 160 characters, ${text}. Use only ids from the input.`;

    expect(unstatedIn("pick", { instructions, schema })).toEqual(unstated);
  },
);
