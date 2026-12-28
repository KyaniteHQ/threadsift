import { expect, it } from "vitest";

import {
  mislabelledTriggers,
  staleDerived,
  undeclaredHolds,
  unjudgedColumns,
  unlistedReads,
  unreadEndTimes,
  untoldQueue,
} from "../tools/stored-state-rules.ts";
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
    expect.stringMatching(
      /^src\/recipes\.ts:2 src\/recipes\.ts#rename runs this update of recipes \(title\)/u,
    ),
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

  expect(
    staleDerived(graph, { ...CARDS, unaffected: { "src/recipes.ts#rename": "no card" } }),
  ).toEqual([expect.stringContaining("lists src/recipes.ts#rename as unaffected")]);
});

it("follows a write in raw SQL", () => {
  const graph =
    graphOf(`export async function dropped({ db }, id) { await db.run(sql\`delete from \${recipes} where id = \${id}\`); }
export async function renamed({ db }, title) { await db.run(sql\`update recipes set title = \${title}\`); }
export async function redrawn({ db }) { await db.run(sql\`insert into \${cards} select id, title from \${recipes}\`); }`);

  expect(staleDerived(graph, CARDS)).toEqual([
    expect.stringMatching(/#dropped runs this delete of recipes/u),
    expect.stringMatching(/#renamed runs this update of recipes/u),
  ]);
});

it("exempts every caller of a write that leaves nothing stale", () => {
  const graph = graphOf(`const drafted = (db, title) => ${RENAME};
export async function first({ db }, title) { await db.batch([drafted(db, title)]); }
export async function second({ db }, title) { await db.batch([drafted(db, title)]); }`);

  expect(staleDerived(graph, CARDS)).toHaveLength(2);
  expect(
    staleDerived(graph, { ...CARDS, unaffected: { "src/recipes.ts#drafted": "no card yet" } }),
  ).toEqual([]);
});

it.for([
  ["a local object", "const patch = { title }; await db.update(recipes).set(patch);"],
  ["a spread of one", "const patch = { title }; await db.update(recipes).set({ ...patch });"],
  ["a parameter without a type", "await db.update(recipes).set(sent);"],
  ["a parameter with a type", "await db.update(recipes).set(typed);"],
  ["a part of a parameter", "await db.update(recipes).set(rest);"],
] as const)("sees the column when it is set through %s", ([, body]) => {
  const graph = graphOf(`type Patch = Partial<Pick<Recipe, "title">> & { rating?: number };
export async function rename({ db }, title, sent, typed: Readonly<Patch>, { id, ...rest }: Patch) { ${body} }`);

  expect(staleDerived(graph, CARDS)).toEqual([
    expect.stringMatching(/^src\/recipes\.ts:3 src\/recipes\.ts#rename /u),
  ]);
});

it("leaves alone a parameter whose type holds no source column", () => {
  const graph = graphOf(`interface Patch { readonly rating: number }
export async function rate({ db }, patch: Readonly<Patch>) { await db.update(recipes).set(patch); }`);

  expect(staleDerived(graph, CARDS)).toEqual([]);
});

const saving = (reasons: string) => `export const RATE_WAIT = "rate";
export const BUDGET_WAIT = "budget";
const woken = (db, reasons) => db.update(jobs).set({ dueAt: 0 }).where(among(jobs.id, reasons));
export async function saved({ db }) { await db.batch([db.insert(offers).values({}), woken(db, [${reasons}])]); }`;

it("asks for the wake of the reason that ended, not of any reason", () => {
  const rule = {
    from: [{ table: "offers" }],
    to: { table: "jobs", columns: ["dueAt"] },
    because: "the job waits for the offer",
    unaffected: {},
    naming: "RATE_WAIT",
  };

  expect(staleDerived(graphOf(saving("BUDGET_WAIT, RATE_WAIT")), rule)).toEqual([]);
  expect(staleDerived(graphOf(saving("BUDGET_WAIT")), rule)).toEqual([
    expect.stringContaining("for RATE_WAIT"),
  ]);
});

const offering = (reason: string) => `export const RATE_WAIT = "rate";
export const BUDGET_WAIT = "budget";
const woken = (db, reasons) => db.update(jobs).set({ dueAt: 0 }).where(among(jobs.id, reasons));
async function offered({ db }) { return [db.insert(offers).values({})]; }
export async function saved(ports) { await ports.db.batch([...(await offered(ports)), woken(ports.db, [${reason}])]); }`;

it("follows a builder of the write to the caller that names the reason", () => {
  const rule = {
    from: [{ table: "offers" }],
    to: { table: "jobs", columns: ["dueAt"] },
    because: "the job waits for the offer",
    unaffected: {},
    naming: "RATE_WAIT",
  } as const;
  expect(staleDerived(graphOf(offering("RATE_WAIT")), rule)).toEqual([]);
  expect(staleDerived(graphOf(offering("BUDGET_WAIT")), rule)).toEqual([
    expect.stringMatching(/#saved runs this insert of offers/u),
  ]);
});

const connecting = (after: string) => `export const RATE_WAIT = "rate";
const woken = (db, reasons) => db.update(jobs).set({ dueAt: 0 }).where(among(jobs.id, reasons));
const reopened = async (db) => db.batch([woken(db, [RATE_WAIT])]);
const kept = async (db) => db.batch([db.insert(offers).values({})]);
export async function connected({ db }) { await kept(db); await ${after}(db); }`;

it("asks that an exempt write is still completed by the function it is left to", () => {
  const rule = {
    from: [{ table: "offers" }],
    to: { table: "jobs", columns: ["dueAt"] },
    because: "the job waits for the offer",
    naming: "RATE_WAIT",
    unaffected: { "src/recipes.ts#kept": "reopened wakes the job" },
    completedBy: { "src/recipes.ts#kept": "src/recipes.ts#reopened" },
  } as const;

  expect(staleDerived(graphOf(connecting("reopened")), rule)).toEqual([]);
  expect(staleDerived(graphOf(connecting("held")), rule)).toEqual([
    expect.stringContaining("src/recipes.ts#connected calls src/recipes.ts#kept and no longer"),
  ]);
});

it("names the caller that makes a job due without telling the queue", () => {
  const silent = `export async function hurry({ db }) { await db.batch([${SOON}]); }`;
  const told = `export async function hurry({ db, jobs: queue }, ports) { await db.batch([${SOON}]); ports.jobs.wake(); }`;

  expect(untoldQueue(graphOf(silent), DUE)).toEqual([
    expect.stringMatching(/^src\/recipes\.ts:2 src\/recipes\.ts#hurry /u),
  ]);
  expect(untoldQueue(graphOf(told), DUE)).toEqual([]);
});

const SETTLED = `import { jobs } from "./tables.ts";
export async function settled({ db }) { await ${SOON}; }`;

it("exempts one function, not another file's function of the same name", () => {
  const graph = writeGraph(
    new Map([
      ["src/tables.ts", TABLES],
      ["src/first.ts", SETTLED],
      ["src/second.ts", SETTLED],
    ]),
  );

  expect(untoldQueue(graph, { ...DUE, unaffected: { "src/first.ts#settled": "waits" } })).toEqual([
    expect.stringMatching(/^src\/second\.ts:2 /u),
  ]);
  expect(untoldQueue(graph, DUE)).toHaveLength(2);
});

it("names a column that nobody has judged, and one that is judged twice", () => {
  const sources = [{ table: "recipes", columns: ["title"] }];

  expect(unjudgedColumns(graphOf(""), sources, { recipes: ["id", "title"] })).toEqual([
    expect.stringContaining("follow from recipes.rating"),
    expect.stringContaining("lists recipes.title"),
  ]);
  expect(unjudgedColumns(graphOf(""), sources, { recipes: ["id", "rating"] })).toEqual([]);
});

it("names a column that the maker of a copy reads and no derivation follows", () => {
  const graph = graphOf(
    "export const drawn = (db) => db.select({ title: recipes.title, stars: recipes.rating }).from(recipes);",
  );
  const making = { ...CARDS, madeBy: ["src/recipes.ts#drawn"], alsoReads: {} } as const;

  expect(unlistedReads(graph, making)).toEqual([
    expect.stringContaining("made from recipes.rating"),
  ]);
  expect(unlistedReads(graph, { ...making, alsoReads: { "recipes.rating": "a stamp" } })).toEqual(
    [],
  );
  expect(unlistedReads(graph, { ...making, madeBy: ["src/recipes.ts#gone"] })).toEqual([
    expect.stringContaining("does not exist any more"),
  ]);
});

it("follows a table that only links rows when the maker of a copy reads it", () => {
  const graph = writeGraph(
    new Map([
      [
        "src/tables.ts",
        `${TABLES}
export const shelves = sqliteTable("shelves", { recipeId: text(), shelfId: text() });`,
      ],
      [
        "src/recipes.ts",
        `import { recipes, shelves } from "./tables.ts";
export const drawn = (db) => db.select({ title: recipes.title }).from(recipes).where(eq(shelves.recipeId, recipes.id));`,
      ],
    ]),
  );
  const making = { ...CARDS, madeBy: ["src/recipes.ts#drawn"], alsoReads: {} } as const;

  expect(unlistedReads(graph, making)).toEqual([expect.stringContaining("made from shelves.*")]);
  expect(unlistedReads(graph, { ...making, from: [...making.from, { table: "shelves" }] })).toEqual(
    [],
  );
});

it("names a pause that no relation ends when the credential in its row is replaced", () => {
  const graph = writeGraph(
    new Map([
      [
        "src/tables.ts",
        `export const mailbox = sqliteTable("mailbox", { id: text(), sealedKey: text(), pausedUntil: integer(), leaseUntil: integer() });
export const plain = sqliteTable("plain", { id: text(), pausedUntil: integer() });`,
      ],
    ]),
  );
  const ends = {
    from: [{ table: "mailbox", columns: ["sealedKey"] }],
    to: { table: "mailbox", columns: ["pausedUntil"] },
  };

  expect(undeclaredHolds(graph, [])).toEqual([
    expect.stringMatching(/^mailbox\.pausedUntil holds calls back/u),
  ]);
  expect(undeclaredHolds(graph, [ends])).toEqual([]);
});

it("compares the tables that triggers write with the ones that say so", () => {
  expect(mislabelledTriggers(new Set(["kept", "own"]), new Set(["kept", "logged"]))).toEqual([
    expect.stringContaining("writes logged"),
    expect.stringContaining("keep own"),
  ]);
});

it("names an end time that no query reads", () => {
  const written =
    "export const opened = (db, id) => db.insert(offers).values({ id, validUntil: 9 });";
  const swept = `${written}
const over = (now) => lt(offers.validUntil, now);
export const swept = (db, now) => db.delete(offers).where(over(now));`;
  const projected = `${written}
export const fields = { end: offers.validUntil };`;

  expect(unreadEndTimes(graphOf(written))).toEqual([
    expect.stringContaining("No query reads offers.validUntil"),
  ]);
  expect(unreadEndTimes(graphOf(projected))).toHaveLength(1);
  expect(unreadEndTimes(graphOf(swept))).toEqual([]);
});
