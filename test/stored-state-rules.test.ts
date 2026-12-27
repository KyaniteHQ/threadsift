import { expect, it } from "vitest";

import { staleDerived, unreadEndTimes, untoldQueue } from "../tools/stored-state-rules.ts";
import { writeGraph } from "../tools/write-graph.ts";

const TABLES = `export const recipes = sqliteTable("recipes", { id: text(), title: text(), rating: integer() });
export const cards = sqliteTable("cards", { id: text(), front: text() });
export const jobs = sqliteTable("jobs", { id: text(), dueAt: integer() });
export const offers = sqliteTable("offers", { id: text(), validUntil: integer() });`;

function graphOf(code: string) {
  return writeGraph(
    new Map([
      ["src/tables.ts", TABLES],
      ["src/recipes.ts", `import { cards, jobs, offers, recipes } from "./tables.ts";\n${code}`],
    ]),
  );
}

const CARDS = {
  from: [{ table: "recipes", columns: ["title"] }],
  to: { table: "cards" },
  because: "a card repeats the title",
  unaffected: {},
};

const DUE = {
  due: [{ table: "jobs", columns: ["dueAt"] }],
  told: ["wake"],
  unaffected: {},
} as const;

const RENAME = "db.update(recipes).set({ title }).where(eq(recipes.id, id))";
const REDRAW = "db.update(cards).set({ front: title }).where(eq(cards.id, id))";
const SOON = "db.update(jobs).set({ dueAt: 0 })";

it("names the caller that leaves a copy stale, also when the write sits in a helper", () => {
  const graph = graphOf(`const renamed = (db, id, title) => ${RENAME};
export async function rename({ db }, id, title) { await db.batch([renamed(db, id, title)]); }`);

  expect(staleDerived(graph, CARDS)).toEqual([
    expect.stringMatching(/^src\/recipes\.ts:2 rename runs this update of recipes \(title\)/u),
  ]);
});

it.for([
  [
    "the copy is written beside it",
    `export async function rename({ db }, id, title) { await db.batch([${RENAME}, ${REDRAW}]); }`,
  ],
  [
    "a caller of the statement adds the copy",
    `const renamed = (db, id, title) => ${RENAME};
const redrawn = (db, id, title) => ${REDRAW};
export async function rename({ db }, id, title) { await db.batch([renamed(db, id, title), redrawn(db, id, title)]); }`,
  ],
  [
    "another column changes",
    "export async function rate({ db }, id, rating) { await db.update(recipes).set({ rating }); }",
  ],
] as const)("accepts a write when %s", ([, code]) => {
  expect(staleDerived(graphOf(code), CARDS)).toEqual([]);
});

it("refuses an exemption that nothing needs", () => {
  const graph = graphOf(
    `export async function rename({ db }, id, title) { await db.batch([${RENAME}, ${REDRAW}]); }`,
  );

  expect(staleDerived(graph, { ...CARDS, unaffected: { rename: "no card" } })).toEqual([
    expect.stringContaining("lists rename as unaffected"),
  ]);
});

it("names the caller that makes a job due without telling the queue", () => {
  const silent = `export async function hurry({ db }) { await db.batch([${SOON}]); }`;
  const told = `export async function hurry({ db, jobs: queue }, ports) { await db.batch([${SOON}]); ports.jobs.wake(); }`;

  expect(untoldQueue(graphOf(silent), DUE)).toEqual([
    expect.stringMatching(/^src\/recipes\.ts:2 hurry /u),
  ]);
  expect(untoldQueue(graphOf(told), DUE)).toEqual([]);
});

it("names an end time that no query reads", () => {
  const written =
    "export const opened = (db, id) => db.insert(offers).values({ id, validUntil: 9 });";
  const swept = `${written}
export const over = (db, now) => db.delete(offers).where(lt(offers.validUntil, now));`;

  expect(unreadEndTimes(graphOf(written))).toEqual([
    expect.stringContaining("No query reads offers.validUntil"),
  ]);
  expect(unreadEndTimes(graphOf(swept))).toEqual([]);
});
