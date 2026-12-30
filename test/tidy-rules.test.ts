import assert from "node:assert/strict";

import { it } from "vitest";

import type { TidySteps } from "../src/core/contract/tidying-contract.ts";
import { tidied } from "../src/features/catalog/core/tidy-rules.ts";
import type { TidyAnswer, TidyQuestion } from "../src/features/catalog/core/tidy-rules.ts";

const TOPIC_OF = [1, 1, 2, 2, 2, 3, 3, 3, 3, 3];

const TAGS_OF: Readonly<Record<number, ReadonlyArray<number>>> = {
  1: [1],
  2: [1],
  5: [2, 4],
  6: [3, 4],
};

const every = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, at) => from + at);

const named = (ids: ReadonlyArray<number>, name: (id: number) => string) =>
  new Map(ids.map((id) => [id, name(id)]));

const sentUpTo = (last: number) => {
  const ids = every(1, last);

  return { items: ids, topics: ids, tags: ids };
};

const SMALL: TidyQuestion = {
  items: every(1, 10).map((id) => ({
    id,
    topicId: TOPIC_OF[id - 1] ?? null,
    tagIds: TAGS_OF[id] ?? [],
  })),
  topics: named([1, 2, 3], (id) => ["One", "Two", "Three"][id - 1] ?? ""),
  tags: named([1, 2, 3, 4], (id) => ["A", "B", "C", "Shared"][id - 1] ?? ""),
  undone: [],
  sent: sentUpTo(10),
  held: new Set(),
};

const topicName = (id: number) => `Topic ${String(id)}`;

const tagName = (id: number) => `Tag ${String(id)}`;

const ONE_EACH: TidyQuestion = {
  ...SMALL,
  items: every(1, 40).map((id) => ({ id, topicId: id, tagIds: [id, 41] })),
  topics: named(every(1, 40), topicName),
  tags: named(every(1, 41), tagName),
  sent: sentUpTo(40),
};

const topic = (from: ReadonlyArray<number>, to: string) => ({ topics: [{ from, to }] });

const move = (items: ReadonlyArray<number>, to: string) => ({ moves: [{ items, topic: to }] });

const tags = (...entries: ReadonlyArray<readonly [ReadonlyArray<number>, string | null]>) => ({
  tags: entries.map(([from, to]) => ({ from, to })),
});

const tagged = (id: number, tagIds: ReadonlyArray<number>) => ({ id, topicId: null, tagIds });

type Row = readonly [
  name: string,
  answer: Partial<TidyAnswer>,
  steps: Partial<TidySteps>,
  question?: Partial<TidyQuestion>,
];

const NOTHING: TidyAnswer & TidySteps = { topics: [], moves: [], tags: [] };

const undone = (steps: Partial<TidySteps>) => ({ undone: [{ ...NOTHING, ...steps }] });

const JOINED = undone({ tags: [{ from: ["A", "B"], to: "C" }] });

const ROWS: ReadonlyArray<Row> = [
  ["joins into a stored name", topic([1], "two"), { topics: [{ from: ["One"], to: "Two" }] }],
  [
    "drops only a tag on one Item",
    tags([[2], null], [[1], null]),
    { tags: [{ from: ["B"], to: null }] },
  ],
  [
    "leaves an Item the last of its tags",
    tags([[1, 2], null], [[3], null], [[4], null]),
    { tags: ["A", "B"].map((name) => ({ from: [name], to: null })) },
    { items: [tagged(1, [1, 2, 3]), tagged(2, [4])] },
  ],
  [
    "counts no tag as dropped that stays on an Item changed meanwhile",
    tags([[2, 3], null]),
    { tags: [{ from: ["C"], to: null }] },
    { held: new Set([5]) },
  ],
  [
    "counts no tag and no topic as joined that stays on an Item changed meanwhile",
    { ...topic([1, 2], "Left"), ...tags([[2, 3], "D"]) },
    { topics: [{ from: ["Two"], to: "Left" }], tags: [{ from: ["C"], to: "D" }] },
    { held: new Set([1, 2, 5]) },
  ],
  [
    "counts a tag once that it drops and then joins",
    tags([[1], null], [[1, 2], "D"]),
    {
      tags: [
        { from: ["A"], to: null },
        { from: ["B"], to: "D" },
      ],
    },
    { items: [tagged(1, [1, 2])] },
  ],
  [
    "keeps a tag it just filled",
    tags([[1], "B"], [[2], null]),
    { tags: [{ from: ["A"], to: "B" }] },
  ],
  ["passes no tag on", tags([[1], "B"], [[2], "D"]), { tags: [{ from: ["A"], to: "B" }] }],
  ["fills no tag it emptied", tags([[2], "D"], [[3], "B"]), { tags: [{ from: ["B"], to: "D" }] }],
  [
    "moves only Items that were sent",
    move([6, 7, 99], "Two"),
    { moves: [{ items: [7], topic: "Two" }] },
    { sent: { ...sentUpTo(10), items: [7] } },
  ],
  [
    "changes only names that were sent",
    { ...topic([1, 2], "Left"), ...tags([[1, 2], "C"]) },
    { topics: [{ from: ["Two"], to: "Left" }], tags: [{ from: ["B"], to: "C" }] },
    { sent: { ...sentUpTo(10), topics: [2], tags: [2] } },
  ],
  [
    "moves an Item once, also out of a topic it just renamed",
    {
      ...topic([3], "Third"),
      moves: [
        { items: [6, 7], topic: "Left" },
        { items: [7, 8], topic: "Right" },
        { items: [7, 9, 10], topic: "Two" },
      ],
    },
    {
      topics: [{ from: ["Three"], to: "Third" }],
      moves: [
        { items: [6, 7], topic: "Left" },
        { items: [9, 10], topic: "Two" },
      ],
    },
  ],
  ["opens no topic for one Item", move([6], "Alone"), {}],
  ["fills no topic beyond half", { ...topic([1, 2], "Three"), ...move(every(1, 10), "New") }, {}],
  ["fills no tag beyond half", tags([every(1, 40), "New"]), {}, ONE_EACH],
  [
    "ignores unknown ids and empty or long names",
    { ...topic([1], "x".repeat(61)), ...move([-1], "Two"), ...tags([[9], "D"], [[1], "\u200B "]) },
    {},
  ],
  [
    "moves at most 20 Items of 40",
    { ...topic(every(1, 20), "Left"), ...move([21, 22], "More") },
    { topics: [{ from: every(1, 20).map((id) => topicName(id)), to: "Left" }] },
    ONE_EACH,
  ],
  [
    "drops at most 10 tags",
    { tags: every(1, 12).map((id) => ({ from: [id], to: null })) },
    { tags: every(1, 10).map((id) => ({ from: [tagName(id)], to: null })) },
    ONE_EACH,
  ],
  [
    "takes 6 topics, 6 moves and 20 tags",
    {
      topics: every(1, 7).map((id) => ({ from: [id], to: `T${String(id)}` })),
      moves: every(8, 14).map((id) => ({ items: [id], topic: topicName(id + 20) })),
      tags: every(1, 21).map((id) => ({ from: [id], to: `G${String(id)}` })),
    },
    {
      topics: every(1, 6).map((id) => ({ from: [topicName(id)], to: `T${String(id)}` })),
      moves: every(8, 13).map((id) => ({ items: [id], topic: topicName(id + 20) })),
      tags: every(1, 20).map((id) => ({ from: [tagName(id)], to: `G${String(id)}` })),
    },
    ONE_EACH,
  ],
  ["repeats no undone join in another order and spelling", tags([[2, 1], "\uFF23"]), {}, JOINED],
  ["repeats no part of an undone join", tags([[2, 3], "C"]), {}, JOINED],
  [
    "joins undone tags elsewhere",
    tags([[2, 3], "D"]),
    { tags: [{ from: ["B", "C"], to: "D" }] },
    JOINED,
  ],
  ["repeats no undone drop", tags([[2], null]), {}, undone({ tags: [{ from: ["b"], to: null }] })],
  [
    "repeats no undone join as a move",
    move([1], "Two"),
    {},
    undone({ topics: [{ from: ["One"], to: "Two" }] }),
  ],
  [
    "repeats no undone move as a join",
    topic([1], "Two"),
    {},
    undone({ moves: [{ items: [1, 2], topic: "TWO" }] }),
  ],
];

const CASES = ROWS.map(([name, answer, steps, question]) => ({ name, answer, steps, question }));

it.each(CASES)("an answer $name", ({ answer, steps, question }) => {
  assert.deepEqual(tidied({ ...SMALL, ...question }, { ...NOTHING, ...answer }).steps, {
    ...NOTHING,
    ...steps,
  });
});
