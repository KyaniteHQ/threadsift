import { getTableName } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { guards, restoreRuns } from "../src/core/schema/schema.ts";
import { BACKUP_TABLES } from "../src/features/backup/core/backup-tables.ts";
import { ComparisonFindings } from "../tools/comparison-findings.ts";
import { SourceModel } from "../tools/source-model.ts";
import { GUARDS, SourceWrites } from "../tools/source-writes.ts";
import { RESTORES, WriteFindings } from "../tools/write-findings.ts";

const KERNEL = {
  "src/schema.ts": `
    export const guards = sqliteTable("guards", { ok: integer("ok") });
    export const restoreRuns = sqliteTable("restores", { id: integer("id").primaryKey() });
    export const notes = sqliteTable("notes", { id: integer("id").primaryKey(), itemId: integer("item_id").unique(), body: text("body"), revision: integer("revision"), state: text("state"), places: text("places"), claimedAt: integer("claimed_at") });
    export const links = sqliteTable("links", { from: text("from"), to: text("to") }, (table) => [primaryKey({ columns: [table.from, table.to] })]);
    export const looks = sqliteTable("looks", { id: integer("id").primaryKey(), value: text("value"), seen: integer("seen") });
    export const BACKUP_TABLES = { notes: {} };
  `,
  "src/doors.ts": `
    import { guards, restoreRuns } from "./schema.ts";
    export function evenIfOvertaken(value) { return value; }
    export function insertGuard(db, condition) { return db.insert(guards).select(db.select({}).where(sql\`\${condition}\`)); }
    export async function guardedBatch(db, condition, writes): Promise<boolean> { return (await db.batch([insertGuard(db, condition), ...writes, db.delete(guards)])) !== null; }
    export function holdsNoRestore(db) { return notExists(db.select().from(restoreRuns)); }
    export function heldBatch(db, writes) { return db.batch([insertGuard(db, holdsNoRestore(db)), ...writes]); }
    export function plainBatch(db, writes) { return db.batch(writes); }
  `,
};

const IMPORTS = `import { guards, links, looks, notes } from "./schema.ts";
import { evenIfOvertaken, guardedBatch, heldBatch, holdsNoRestore, plainBatch } from "./doors.ts";
`;

function findingsIn(code: string): ReadonlyArray<string> {
  const texts = new Map(Object.entries({ ...KERNEL, "src/case.ts": IMPORTS + code }));

  const writes = new SourceWrites(new SourceModel(texts));

  return [...new WriteFindings(writes).all(), ...new ComparisonFindings(writes).all()];
}

const REFUSED = {
  "an upsert by key alone": [
    "async function save(db, value) { await db.insert(looks).values({ id: 1, value }).onConflictDoUpdate({ target: looks.id, set: { value } }); }",
    "lands whatever changed",
  ],
  "an update through a builder that names only a unique column": [
    `function moved(db, id) { return db.update(looks).set({ value: null }).where(eq(looks.id, id)); }
     async function run(db, id) { return moved(db, id); }`,
    "lands whatever changed",
  ],
  "a plain write in a door without a guard": [
    "async function run(db, id) { await plainBatch(db, [db.delete(looks).where(eq(looks.id, id))]); }",
    "lands whatever changed",
  ],
  "writes that an awaited function made, in a bare batch": [
    "async function run(db, unit) { const { writes } = await unit.advance(db); await db.batch([...writes]); }",
    "made from an earlier read",
  ],
  "a library insert behind another guard than the Restore hold": [
    "function keep(db, id) { return guardedBatch(db, sql`${id} > 0`, [db.insert(notes).values({ id })]); }",
    "a Restore is filling",
  ],
  "a guard that always holds": [
    "function close(db, id) { return guardedBatch(db, sql`1`, [db.delete(looks).where(eq(looks.id, id))]); }",
    "always holds",
  ],
  "a condition that an absent value turns off": [
    "async function close(db, id, seen) { await db.delete(looks).where(and(eq(looks.id, id), seen === null ? undefined : eq(looks.value, seen))); }",
    "always holds",
  ],
  "a refused batch that the function reports as done": [
    "async function close(db, id, open) { await guardedBatch(db, open, [db.delete(looks).where(eq(looks.id, id))]); return { kind: 'closed' }; }",
    "may match no row",
  ],
  "a body cleared without raising its revision": [
    `function stored(db, body, held) { return heldBatch(db, [db.update(notes).set({ body, revision: sql\`\${notes.revision} + 1\` }).where(held)]); }
     function cleared(db, held) { return heldBatch(db, [db.update(notes).set({ body: null }).where(held)]); }`,
    "leaves its revision",
  ],
  "a stored JSON column compared as a whole": [
    "const same = (places) => sql`json_extract(${notes.places}, '$.a') is not null and ${notes.places} = ${places}`;",
    "compares JSON as text",
  ],
  "SQL text compared with an object's JSON": [
    "const same = (shown) => sql`(select json_object('a', 1, 'b', 2)) is ${JSON.stringify(shown)}`;",
    "compares JSON as text",
  ],
  "a replaced value that alone proves nothing changed": [
    "async function moved(db, id, seen, next) { await db.update(looks).set({ value: next }).where(and(eq(looks.id, id), sql`${looks.value} = ${seen}`)); }",
    "come back to it",
  ],
  "a claim's counter set back to the start": [
    `const holds = (claim) => and(eq(notes.id, claim.id), sql\`\${notes.revision} = \${claim.revision}\`);
     function reopened(db, open) { return guardedBatch(db, open, [db.update(notes).set({ revision: 0 }).where(eq(notes.state, "failed"))]); }`,
    "an older holder may still carry",
  ],
  "one part of a key listed for many rows": [
    "function sources(db, ids) { return db.select({ from: links.from }).from(links).where(inArray(links.to, ids)); }",
    "can hold several rows",
  ],
} as const;

const ACCEPTED = {
  "an update that names the revision it read":
    "async function save(db, id, seen) { await db.update(looks).set({ value: 'a' }).where(and(eq(looks.id, id), eq(looks.seen, seen))); }",
  "an insert that yields to a row that is there":
    "async function save(db, id) { await db.insert(looks).values({ id }).onConflictDoNothing(); }",
  "a key-only write behind a guard":
    "function save(db, id, open) { return guardedBatch(db, open, [db.delete(looks).where(eq(looks.id, id))]); }",
  "a marked write, alone and in a batch": `async function save(db, id) {
      await evenIfOvertaken(db.delete(looks).where(eq(looks.id, id)));
      await db.batch([evenIfOvertaken(db.delete(looks))]);
    }`,
  "a library insert under the hold":
    "function keep(db, id) { return heldBatch(db, [db.insert(notes).values({ id })]); }",
  "a library insert whose guard asks for the hold":
    "function keep(db, id) { return guardedBatch(db, sql`${id} > 0 and ${holdsNoRestore(db)}`, [db.insert(notes).values({ id })]); }",
  "a library row that moves out of a state it names":
    "async function end(db, id) { await db.update(notes).set({ state: 'done' }).where(and(eq(notes.id, id), eq(notes.state, 'open'))); }",
  "a refused batch whose answer decides":
    "async function close(db, id, open) { if (!(await guardedBatch(db, open, [db.delete(looks).where(eq(looks.id, id))]))) return null; return { kind: 'closed' }; }",
  "a refused batch before a throw":
    "async function close(db, id, open) { if (id > 1) { await guardedBatch(db, open, [db.delete(looks).where(eq(looks.id, id))]); throw new Error('no'); } return 1; }",
  "SQL text compared with JSON whose keys are written out":
    "const same = (shown) => { const text = JSON.stringify(shown.map(({ a, b }) => ({ a, b }))); return sql`(select json_object('a', 1, 'b', 2)) is ${text}`; };",
  "a replaced value compared together with the time of the last write":
    "async function moved(db, id, seen, next) { await db.update(notes).set({ state: next }).where(and(eq(notes.id, id), eq(notes.state, seen.state), eq(notes.claimedAt, seen.claimedAt))); }",
  "a state that moves on from one that is written out":
    "async function ended(db, id) { await db.update(looks).set({ value: 'done' }).where(and(eq(looks.id, id), eq(looks.value, 'open'))); }",
  "one part of a key listed once, and with the rest of the key named": `
    const sources = (db, ids) => db.selectDistinct({ from: links.from }).from(links).where(inArray(links.to, ids));
    const into = (db, id) => db.select({ from: links.from }).from(links).where(eq(links.to, id));`,
  "a JSON column that is or is not null":
    "const set = sql`json_extract(${notes.places}, '$.a') = 1 and ${notes.places} is not null`;",
} as const;

describe("check:writes", () => {
  it.each(Object.entries(REFUSED))("refuses %s", (_name, [code, problem]) => {
    expect(findingsIn(code)).toEqual([expect.stringContaining(problem)]);
  });

  it.each(Object.entries(ACCEPTED))("accepts %s", (_name, code) => {
    expect(findingsIn(code)).toEqual([]);
  });

  it("names tables that the schema holds", () => {
    expect([getTableName(guards), getTableName(restoreRuns)]).toEqual([GUARDS, RESTORES]);
    expect(BACKUP_TABLES).toHaveProperty("notes");
  });
});
