import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { SourceModel } from "../tools/checks/writes/source-model.ts";
import { writeProblems } from "../tools/checks/writes/write-rules.ts";

const KERNEL = {
  "src/schema.ts": `
    export const guards = sqliteTable("guards", { ok: integer("ok") });
    export const restoreRuns = sqliteTable("restores", { id: integer("id").primaryKey() });
    export const notes = sqliteTable("notes", { id: integer("id").primaryKey(), itemId: integer("item_id").unique(), body: text("body"), revision: integer("revision"), state: text("state"), places: text("places"), claimedAt: integer("claimed_at") });
    export const links = sqliteTable("links", { from: text("from"), to: text("to") }, (table) => [primaryKey({ columns: [table.from, table.to] })]);
    export const looks = sqliteTable("looks", { id: integer("id").primaryKey(), value: text("value"), seen: integer("seen") });
    export const jobs = sqliteTable("jobs", { id: integer("id").primaryKey(), state: text("state"), attempts: integer("attempts") });
    export const databaseIdentity = sqliteTable("database_identity", { id: integer("id").primaryKey() });
    export const runs = sqliteTable("runs", { id: integer("id").primaryKey(), state: text("state"), claimedAt: integer("claimed_at"), leaseClaim: text("lease_claim") });
    export const pages = sqliteTable("pages", { id: integer("id").primaryKey(), generation: integer("generation") });
    export const copies = sqliteTable("copies", { id: integer("id").primaryKey(), generation: integer("generation") });
    export const replies = sqliteTable("replies", { itemId: integer("item_id"), position: integer("position"), generation: integer("generation") }, (table) => [primaryKey({ columns: [table.itemId, table.position, table.generation] })]);
    export const BACKUP_TABLES = { notes: {}, runs: {} };
  `,
  "src/doors.ts": `
    import { databaseIdentity, guards, jobs, notes, restoreRuns } from "./schema.ts";
    export function evenIfOvertaken(value) { return value; }
    export function insertGuard(db, condition) { return db.insert(guards).select(db.select({}).where(sql\`\${condition}\`)); }
    export async function guardedBatch(db, condition, writes): Promise<boolean> { return (await db.batch([insertGuard(db, condition), ...writes, db.delete(guards)])) !== null; }
    export function holdsNoRestore(db) { return notExists(db.select().from(restoreRuns)); }
    export function heldBatch(db, writes) { return db.batch([insertGuard(db, holdsNoRestore(db)), ...writes]); }
    export function holding(job: JobClaim) { return sql\`exists (select 1 from \${jobs} where \${jobs.id} = \${job.id} and \${jobs.attempts} = \${job.attempts})\`; }
    export function showsLibrary(library) { return sql\`\${library} = (select \${databaseIdentity.id} from \${databaseIdentity})\`; }
    export function plainBatch(db, writes) { return db.batch(writes); }
    export function stored(db, body, held) { return heldBatch(db, [db.update(notes).set({ body, revision: sql\`\${notes.revision} + 1\` }).where(held)]); }
  `,
};

const IMPORTS = `import { copies, guards, jobs, links, looks, notes, pages, replies, restoreRuns, runs } from "./schema.ts";
import * as doors from "./doors.ts";
import { evenIfOvertaken, guardedBatch, heldBatch, holding, holdsNoRestore, plainBatch } from "./doors.ts";
`;

const MOVED = "const moved = (db, value) => evenIfOvertaken(db.update(looks).set({ value }));";

function findingsIn(code: string): ReadonlyArray<string> {
  const texts = new Map(Object.entries({ ...KERNEL, "src/case.ts": IMPORTS + code }));

  return writeProblems(new SourceModel(texts));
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
    "function cleared(db, held) { return heldBatch(db, [db.update(notes).set({ body: null }).where(held)]); }",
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
  "a key condition that was put in a constant first": [
    "async function run(db, id) { const mine = sql`${looks.id} = ${id}`; await db.delete(looks).where(mine); }",
    "lands whatever changed",
  ],
  "a key behind an or beside a real condition": [
    "async function run(db, id, seen) { await db.delete(looks).where(or(eq(looks.id, id), eq(looks.seen, seen))); }",
    "lands whatever changed",
  ],
  "writes that one promise waits for": [
    "async function run(db, ids) { await Promise.all(ids.map((id) => db.delete(looks).where(eq(looks.id, id)))); }",
    "lands whatever changed",
  ],
  "a write that is continued and not awaited": [
    "function run(db, id) { return db.delete(looks).where(eq(looks.id, id)).then(() => null); }",
    "lands whatever changed",
  ],
  "a write pushed onto the list of a bare batch": [
    "async function run(db, id) { const all = []; all.push(db.delete(looks).where(eq(looks.id, id))); await db.batch(all); }",
    "lands whatever changed",
  ],
  "a write that another function only passes on": [
    `function evenIfUnseen(value) { return value; }
     async function run(db, id) { await evenIfUnseen(db.delete(looks).where(eq(looks.id, id))); }`,
    "lands whatever changed",
  ],
  "a function of the same name as the marker": [
    `const other = () => { function evenIfOvertaken(value) { return value; }
     return async (db, id) => { await evenIfOvertaken(db.delete(looks).where(eq(looks.id, id))); }; };`,
    "lands whatever changed",
  ],
  "a key-only write behind the Restore hold alone": [
    "async function run(db, id) { await read(id); return heldBatch(db, [db.delete(looks).where(eq(looks.id, id))]); }",
    "lands whatever changed",
  ],
  "a Restore hold that another condition can replace": [
    "function keep(db, id, forced) { return guardedBatch(db, or(holdsNoRestore(db), forced), [db.insert(notes).values({ id })]); }",
    "a Restore is filling",
  ],
  "a Restore hold that nothing uses": [
    "async function keep(db, id) { holdsNoRestore(db); await db.insert(notes).values({ id }).onConflictDoNothing(); }",
    "a Restore is filling",
  ],
  "a constant condition that has a name": [
    "const ANY = sql`true`; function close(db, id) { return guardedBatch(db, ANY, [db.delete(looks).where(eq(looks.id, id))]); }",
    "always holds",
  ],
  "a constant condition that a declaration gives": [
    "const kind = { holds: () => sql`1` };",
    "always holds",
  ],
  "a condition that a falsy value turns off": [
    "async function close(db, id, seen) { const same = seen && eq(looks.value, seen); await db.delete(looks).where(and(eq(looks.id, id), same)); }",
    "always holds",
  ],
  "a refused batch that is only continued": [
    "function close(db, id, open) { return guardedBatch(db, open, [db.delete(looks).where(eq(looks.id, id))]).then(() => 'closed'); }",
    "may match no row",
  ],
  "an answer that is kept and never read": [
    "async function close(db, id, open) { const landed = await guardedBatch(db, open, [db.delete(looks).where(eq(looks.id, id))]); void landed; return 'closed'; }",
    "may match no row",
  ],
  "a conditional write whose rows nobody counts": [
    "async function close(db, id, seen) { await db.delete(looks).where(and(eq(looks.id, id), eq(looks.seen, seen))); return 'closed'; }",
    "may match no row",
  ],
  "a revision that is written back as it was": [
    "function cleared(db, held) { return heldBatch(db, [db.update(notes).set({ body: null, revision: notes.revision }).where(held)]); }",
    "leaves its revision",
  ],
  "a claim's counter lowered through a name": [
    `const holds = (claim) => eq(notes.revision, claim.revision);
     const FIRST = 0;
     function reopened(db, open) { return guardedBatch(db, open, [db.update(notes).set({ revision: FIRST }).where(eq(notes.state, "failed"))]); }`,
    "an older holder may still carry",
  ],
  "one part of a key listed for many rows": [
    "function sources(db, ids) { return db.select({ from: links.from }).from(links).where(inArray(links.to, ids)); }",
    "can hold several rows",
  ],
  "a table whose only writer leaves the revision": [
    "async function placed(db, id, seen, places) { await heldBatch(db, [db.update(notes).set({ places }).where(and(eq(notes.id, id), eq(notes.revision, seen)))]); }",
    "leaves its revision",
  ],
  "a revision that is set to the number it has": [
    "function touched(db, held) { return heldBatch(db, [db.update(notes).set({ revision: sql`${notes.revision}` }).where(held)]); }",
    "without raising it",
  ],
  "columns that a spread brings to a table with a revision": [
    "async function saved(db, id, seen, change) { await heldBatch(db, [db.update(notes).set({ ...change }).where(and(eq(notes.id, id), eq(notes.revision, seen)))]); }",
    "leaves its revision",
  ],
  "an operator that was imported under another name": [
    `import { eq as same } from "drizzle-orm";
     async function run(db, id) { await db.delete(looks).where(same(looks.id, id)); }`,
    "lands whatever changed",
  ],
  "a condition that is left out": [
    "async function run(db) { await db.delete(looks).where(undefined); }",
    "lands whatever changed",
  ],
  "a door that is reached through its module": [
    "function keep(db, id) { return doors.guardedBatch(db, sql`${id} > 0`, [db.insert(notes).values({ id })]); }",
    "a Restore is filling",
  ],
  "a statement that one of two branches starts": [
    `async function run(db, id, all) {
       const gone = all ? db.delete(looks) : db.delete(looks).where(eq(looks.seen, id));
       await gone;
     }`,
    "lands whatever changed",
  ],
  "a list of promises that is spread into another": [
    "async function run(db, ids) { const gone = ids.map((id) => db.delete(looks).where(eq(looks.id, id))); await Promise.all([...gone]); }",
    "lands whatever changed",
  ],
  "a raw batch with only the hold as its guard, after a wait": [
    `import { insertGuard } from "./doors.ts";
     async function run(db, id) { await read(id); await db.batch([insertGuard(db, holdsNoRestore(db)), db.delete(looks).where(eq(looks.id, id))]); }`,
    "lands whatever changed",
  ],
  "a query about restores that asks for no hold": [
    "async function keep(db, id) { const past = await db.select().from(restoreRuns); await db.insert(notes).values({ id, body: String(past.length) }).onConflictDoNothing(); }",
    "a Restore is filling",
  ],
  "a constant condition behind a named function": [
    "const always = () => sql`1`; const kind = { holds: always };",
    "always holds",
  ],
  "a constant condition for a guard that another function reads": [
    `function guardRows(db, condition) { return db.select({ ok: sql\`\${condition}\` }); }
     function insertAsked(db, condition) { return db.insert(guards).select(guardRows(db, condition)); }
     function close(db, id) { return { writes: [insertAsked(db, sql\`1\`), db.delete(looks).where(eq(looks.id, id))] }; }`,
    "always holds",
  ],
  "writes of an awaited function that a list pattern takes apart": [
    "async function run(db, unit) { const { writes } = await unit.advance(db); const [first, ...rest] = [...writes]; await db.batch([first, ...rest]); }",
    "made from an earlier read",
  ],
  "a library row changed because no job is open": [
    "async function kept(db, id) { await db.update(runs).set({ claimedAt: 1 }).where(and(eq(runs.id, id), notExists(db.select().from(jobs).where(eq(jobs.state, 'open'))))); }",
    "a Restore is filling",
  ],
  "a constant condition that a task carries": ["const start = { holds: sql`1` };", "always holds"],
  "an insert that yields and whose rows nobody reads": [
    "async function open(db, id) { await db.insert(looks).values({ id }).onConflictDoNothing().returning({ id: looks.id }); return 'opened'; }",
    "may match no row",
  ],
  "a held batch that a condition can refuse and nobody asks": [
    `async function answered(db, id, open): Promise<boolean> { return (await guardedBatch(db, open, [db.delete(looks).where(eq(looks.id, id))])); }
     async function close(db, id, open) { await answered(db, id, open); return 'closed'; }`,
    "may match no row",
  ],
  "a state that moves whatever it was, behind the hold alone": [
    "function end(db, id) { return heldBatch(db, [db.update(runs).set({ state: 'done' }).where(eq(runs.id, id))]); }",
    "lands whatever changed",
  ],
  "a library row deleted without the hold": [
    "async function drop(db, id, seen) { await db.delete(notes).where(and(eq(notes.id, id), eq(notes.revision, seen))); }",
    "a Restore is filling",
  ],
  "the row of a claim without the claim": [
    "async function done(db, job: JobClaim) { await db.update(jobs).set({ state: 'done' }).where(and(eq(jobs.id, job.id), eq(jobs.state, 'running'))); }",
    "names the row of a claim and not the claim",
  ],
  "a claim that the write does not mention": [
    "async function swept(db, job: JobClaim, open) { log(job); await guardedBatch(db, exists(open), [db.delete(looks).where(eq(looks.seen, 1))]); }",
    "handed a claim",
  ],
  "an earlier value that the caller gives and the write leaves out": [
    "function moved(db, id, previousSeen) { log(previousSeen); return heldBatch(db, [db.update(looks).set({ value: 'a' }).where(eq(looks.id, id))]); }",
    "what it read earlier",
  ],
  "writes from a value that this check cannot follow": [
    "async function run(db, task) { const answer = intake(task); await db.batch(answer.writes); }",
    "cannot follow them",
  ],
  "a JSON column compared through eq": [
    "const same = (places) => eq(notes.places, JSON.stringify(places));",
    "compares JSON as text",
  ],
  "two objects compared as JSON text": [
    "const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);",
    "compares JSON as text",
  ],
  "rows counted in every generation": [
    "function many(db, id) { return db.select({ n: sql`count(*)` }).from(replies).where(eq(replies.itemId, id)); }",
    "several generations",
  ],
  "rows counted in every generation for each group": [
    "function many(db) { return db.select({ id: replies.itemId, n: count() }).from(replies).groupBy(replies.itemId); }",
    "several generations",
  ],
  "rows counted in every generation inside a statement": [
    "const total = sql`(select count(*) from ${replies} where ${replies.itemId} = ${looks.id})`;",
    "several generations",
  ],
  "a write of a held batch that matches no row and is reported as done": [
    "async function move(db, id, from) { await heldBatch(db, [db.update(looks).set({ value: 'b' }).where(and(eq(looks.id, id), lt(looks.seen, from)))]); return 'moved'; }",
    "may match no row",
  ],
  "a write that matches no row before the files it frees go": [
    "async function discard(db, files, id): Promise<void> { await heldBatch(db, [db.delete(looks).where(and(eq(looks.id, id), isNull(looks.value)))]); await files.delete(id); }",
    "may match no row",
  ],
  "a constant condition for a task whose answer writes nothing": [
    "const kind = { holds: () => sql`1`, publish: () => ({ writes: [] }) };",
    "always holds",
  ],
  "a write that is handed a session and does not ask for it": [
    "async function drop(db, sessionId, seen) { await db.delete(looks).where(and(eq(looks.id, 1), eq(looks.seen, seen))); }",
    "asks nobody whether that claim or session still holds",
  ],
  "a write under another part of the lease it is handed": [
    `const owned = (lease) => eq(runs.leaseClaim, lease.claim);
     async function close(db, lease: Lease) { await guardedBatch(db, holdsNoRestore(db), [db.update(looks).set({ value: 'b' }).where(and(eq(looks.id, 1), eq(looks.seen, lease.place)))]); }`,
    "asks nobody whether that claim or session still holds",
  ],
  "a write that leaves out what was tested on the row": [
    `${MOVED}
     async function close(db, id, now) { const [look] = await db.select().from(looks).where(eq(looks.id, id)); if (look?.value !== "open") return; await db.update(looks).set({ value: "done" }).where(and(eq(looks.id, id), isNull(looks.seen))); }`,
    "follows a test of looks.value",
  ],
  "a row from a helper, tested through a name before a delete": [
    `${MOVED}
     async function lookOf(db, id) { const [row] = await db.select({ shown: looks.value }).from(looks).where(eq(looks.id, id)); return row; }
     async function drop(db, id, now) { const row = await lookOf(db, id); const failed = row?.shown === "failed"; if (!failed) return; await db.delete(looks).where(and(eq(looks.id, id), isNull(looks.seen))); }`,
    "follows a test of looks.value",
  ],
  "a test in a helper and a statement that a helper builds": [
    `${MOVED}
     const isDone = ({ value }) => value === "done";
     function cleared(db, id, now) { return db.update(looks).set({ seen: 0 }).where(and(eq(looks.id, id), isNull(looks.seen))); }
     async function clear(db, id, now) { const look = await db.select().from(looks).where(eq(looks.id, id)).then(([row]) => row); if (isDone(look)) await db.batch([cleared(db, id, now)]); }`,
    "follows a test of looks.value",
  ],
  "a row that the query only picks while it holds a value": [
    `${MOVED}
     async function end(db, id, now) { const [open] = await db.select({ id: looks.id }).from(looks).where(and(eq(looks.id, id), eq(looks.value, "open"))); if (!open) return; await db.update(looks).set({ seen: now }).where(and(eq(looks.id, id), isNull(looks.seen))); }`,
    "follows a test of looks.value",
  ],
  "a row that arrives inside an object from a helper that takes the table": [
    `${MOVED}
     function rowsOf(db, table, id) { return db.select().from(table).where(eq(table.id, id)); }
     async function loaded(db, id) { const [look] = await rowsOf(db, looks, id); return { look, at: id }; }
     function cleared(db, id) { return db.delete(looks).where(and(eq(looks.id, id), isNull(looks.seen))); }
     async function drop(db, id) { const { look } = await loaded(db, id); return look.value === null ? { writes: [cleared(db, id)] } : null; }`,
    "follows a test of looks.value",
  ],
  "a test in the callback that takes the row": [
    `${MOVED}
     function close(db, id) { return db.select().from(looks).where(eq(looks.id, id)).then(([look]) => look?.value === "open" ? db.batch([db.delete(looks).where(and(eq(looks.id, id), isNull(looks.seen)))]) : null); }`,
    "follows a test of looks.value",
  ],
  "a write whose builder another call runs behind a guard": [
    `${MOVED}
     const drop = (db, id) => db.delete(looks).where(and(eq(looks.id, id), isNull(looks.seen)));
     async function run(db, id) { const [row] = await db.select().from(looks).where(eq(looks.id, id)); if (row?.value !== "open") return; const same = exists(db.select().from(looks).where(and(eq(looks.id, id), eq(looks.value, "open")))); if (id === 1) return guardedBatch(db, same, [drop(db, id)]); return db.batch([drop(db, id)]); }`,
    "follows a test of looks.value",
  ],
  "a tested value behind a column that one change of it leaves": [
    `const moved = (db, value, flag) => evenIfOvertaken(db.update(looks).set(flag ? { value, seen: 1 } : { value }));
     async function close(db, id) { const [row] = await db.select().from(looks).where(eq(looks.id, id)); if (row?.value !== "open") return; await db.delete(looks).where(and(eq(looks.id, id), isNull(looks.seen))); }`,
    "follows a test of looks.value",
  ],
  "a value that the chain takes from the row": [
    `${MOVED}
     async function close(db, id) { const value = await db.select().from(looks).where(eq(looks.id, id)).then(([row]) => row?.value); if (value !== "open") return; await db.delete(looks).where(and(eq(looks.id, id), isNull(looks.seen))); }`,
    "follows a test of looks.value",
  ],
  "the key of a row that the query only picks while it holds a value": [
    `${MOVED}
     async function close(db, id) { const [row] = await db.select().from(looks).where(and(eq(looks.id, id), eq(looks.value, "open"))); if (row?.id === undefined) return; await db.delete(looks).where(and(eq(looks.id, id), isNull(looks.seen))); }`,
    "follows a test of looks.value",
  ],
  "a value that the writer takes and tests": [
    `${MOVED}
     async function drop(db, id, value) { if (value !== "open") return; await db.delete(looks).where(and(eq(looks.id, id), isNull(looks.seen))); }
     async function close(db, id) { const [row] = await db.select().from(looks).where(eq(looks.id, id)); await drop(db, id, row?.value); }`,
    "follows a test of looks.value",
  ],
  "a test on the left of a returned short circuit": [
    `${MOVED}
     async function close(db, id) { const [row] = await db.select().from(looks).where(eq(looks.id, id)); return row?.value === "open" && (await db.delete(looks).where(and(eq(looks.id, id), isNull(looks.seen)))); }`,
    "follows a test of looks.value",
  ],
  "a write that is three calls away": [
    `${MOVED}
     async function close(db, id) { const [row] = await db.select().from(looks).where(eq(looks.id, id)); if (row?.value !== "open") return; await first(db, id); }
     async function first(db, id) { await second(db, id); }
     async function second(db, id) { await third(db, id); }
     async function third(db, id) { await db.delete(looks).where(and(eq(looks.id, id), isNull(looks.seen))); }`,
    "follows a test of looks.value",
  ],
  "a test that a helper turns into a word": [
    `${MOVED}
     const stateOf = (row) => { if (row?.value === "open") return { state: "again" }; return { state: "none" }; };
     async function close(db, id) { const [row] = await db.select().from(looks).where(eq(looks.id, id)); const { state } = stateOf(row); if (state === "again") await db.delete(looks).where(and(eq(looks.id, id), isNull(looks.seen))); }`,
    "follows a test of looks.value",
  ],
} as const;

const ACCEPTED = {
  "the row of a claim behind the claim of its job": `const same = (seen) => eq(notes.revision, seen.revision);
     async function drop(db, job: JobClaim) { await guardedBatch(db, holding(job), [db.delete(notes).where(eq(notes.id, job.noteId))]); }`,
  "an answer that was known before the write":
    "async function check(db, seen) { const result = await verify(seen); await db.delete(looks).where(eq(looks.seen, seen)); return result; }",
  "a number that is copied from a column that only rises": `const risen = (db, id) => db.update(pages).set({ generation: sql\`\${pages.generation} + 1\` }).where(and(eq(pages.id, id), sql\`\${pages.generation} > 0\`));
     const carried = (db, id, from, to) => db.update(copies).set({ generation: to }).where(and(eq(copies.id, id), eq(copies.generation, from)));`,
  "a constant condition for an answer that writes nothing":
    "const kind = { current: () => sql`1`, publish: () => ({ writes: [] }) };",
  "an update that compares the revision it raises":
    "async function saved(db, id, seen) { const rows = await heldBatch(db, [db.update(notes).set({ body: 'a', revision: seen + 1 }).where(and(eq(notes.id, id), eq(notes.revision, seen)))]); return rows; }",
  "a value that the revision does not cover":
    "function placed(db, id, seen, places) { return heldBatch(db, [db.update(notes).set({ places: evenIfOvertaken(places) }).where(and(eq(notes.id, id), eq(notes.revision, seen)))]); }",
  "a library row deleted under the hold":
    "function drop(db, id, seen) { return heldBatch(db, [db.delete(notes).where(and(eq(notes.id, id), eq(notes.revision, seen)))]); }",
  "a key-only write behind the Restore hold that follows no wait":
    "function run(db, id) { return heldBatch(db, [db.delete(looks).where(eq(looks.id, id))]); }",
  "the row of a claim together with the claim":
    "async function done(db, job: JobClaim) { await db.update(jobs).set({ state: 'done' }).where(and(eq(jobs.id, job.id), holding(job))); }",
  "a claim that the guard asks for":
    "function done(db, job: JobClaim) { return guardedBatch(db, holding(job), [db.update(jobs).set({ state: 'done' }).where(eq(jobs.id, job.id))]); }",
  "one part of a key listed once by grouping":
    "function sources(db, ids) { return db.select({ from: links.from }).from(links).where(inArray(links.to, ids)).groupBy(links.from); }",
  "rows of several generations counted once each":
    "function many(db) { return db.select({ n: countDistinct(replies.itemId) }).from(replies); }",
  "rows counted in one generation":
    "function many(db, id, now) { return db.select({ n: sql`count(*)` }).from(replies).where(and(eq(replies.itemId, id), eq(replies.generation, now))); }",
  "reads that this check cannot follow":
    "async function run(db, page) { const answer = reads(page); return db.batch(answer.reads); }",
  "an update that names the revision it read":
    "async function save(db, id, seen) { await db.update(looks).set({ value: 'a' }).where(and(eq(looks.id, id), eq(looks.seen, seen))); }",
  "an insert that yields to a row that is there":
    "async function save(db, id) { await db.insert(looks).values({ id }).onConflictDoNothing(); }",
  "a key-only write behind a guard":
    "function save(db, id, open) { return guardedBatch(db, open, [db.delete(looks).where(eq(looks.id, id))]); }",
  "a key-only write behind the Restore hold and a claim":
    "function run(db, id, live) { return guardedBatch(db, sql`${live} and ${holdsNoRestore(db)}`, [db.delete(looks).where(eq(looks.id, id))]); }",
  "rows that a query picks inside the statement":
    "async function run(db) { await db.delete(looks).where(inArray(looks.id, db.select({ id: notes.id }).from(notes))); }",
  "a marked write, alone and in a batch": `async function save(db, id) {
      await evenIfOvertaken(db.delete(looks).where(eq(looks.id, id)));
      await db.batch([evenIfOvertaken(db.delete(looks))]);
    }`,
  "a library insert under the hold":
    "function keep(db, id) { return heldBatch(db, [db.insert(notes).values({ id }).onConflictDoNothing()]); }",
  "a library insert whose guard asks for the hold":
    "function keep(db, id) { return guardedBatch(db, sql`${id} > 0 and ${holdsNoRestore(db)}`, [db.insert(notes).values({ id })]); }",
  "a library row that moves out of a state it names":
    "async function end(db, id) { await db.update(runs).set({ state: 'done' }).where(and(eq(runs.id, id), eq(runs.state, 'open'))); }",
  "a refused batch whose answer decides":
    "async function close(db, id, open) { if (!(await guardedBatch(db, open, [db.delete(looks).where(eq(looks.id, id))]))) return null; return { kind: 'closed' }; }",
  "a refused batch before a throw":
    "async function close(db, id, open) { if (id > 1) { await guardedBatch(db, open, [db.delete(looks).where(eq(looks.id, id))]); throw new Error('no'); } return 1; }",
  "SQL text compared with JSON whose keys are written out":
    "const same = (shown) => { const text = JSON.stringify(shown.map(({ a, b }) => ({ a, b }))); return sql`(select json_object('a', 1, 'b', 2)) is ${text}`; };",
  "a replaced value compared together with the time of the last write":
    "async function moved(db, id, seen, next) { await db.update(runs).set({ state: next }).where(and(eq(runs.id, id), eq(runs.state, seen.state), eq(runs.claimedAt, seen.claimedAt))); }",
  "a state that moves on from one that is written out":
    "async function ended(db, id) { await db.update(looks).set({ value: 'done' }).where(and(eq(looks.id, id), eq(looks.value, 'open'))); }",
  "one part of a key listed once, and with the rest of the key named": `
    const sources = (db, ids) => db.selectDistinct({ from: links.from }).from(links).where(inArray(links.to, ids));
    const into = (db, id) => db.select({ from: links.from }).from(links).where(eq(links.to, id));`,
  "a JSON column that is or is not null":
    "const set = sql`json_extract(${notes.places}, '$.a') = 1 and ${notes.places} is not null`;",
  "a tested value that the write names again": `${MOVED}
     async function close(db, id) { const [look] = await db.select().from(looks).where(eq(looks.id, id)); if (look?.value !== "open") return; await db.update(looks).set({ value: "done" }).where(and(eq(looks.id, id), eq(looks.value, "open"))); }`,
  "a tested value that a guard of the batch asks": `${MOVED}
     async function drop(db, id) { const [look] = await db.select().from(looks).where(eq(looks.id, id)); if (look?.value !== "open") return; const open = exists(db.select().from(looks).where(and(eq(looks.id, id), eq(looks.value, "open")))); await guardedBatch(db, open, [db.delete(looks).where(eq(looks.id, id))]); }`,
  "a tested value behind a column that every change of it sets": `
     const moved = (db, value, now) => evenIfOvertaken(db.update(looks).set({ value, seen: now }));
     async function close(db, id) { const [look] = await db.select().from(looks).where(eq(looks.id, id)); if (look?.value !== "open") return; await db.delete(looks).where(and(eq(looks.id, id), isNull(looks.seen))); }`,
  "a tested value that no update changes": `${MOVED}
     async function close(db, id, now) { const [look] = await db.select().from(looks).where(eq(looks.id, id)); if (look?.seen !== 0) return; await db.update(looks).set({ value: "done" }).where(and(eq(looks.id, id), isNull(looks.value))); }`,
  "a test in a branch that ends before the write": `${MOVED}
     async function close(db, id) { const [row] = await db.select().from(looks).where(eq(looks.id, id)); if (id === 1) { if (row?.value !== "open") return; return; } await db.delete(looks).where(and(eq(looks.id, id), isNull(looks.seen))); }`,
} as const;

describe("check:writes", () => {
  it.each(Object.entries(REFUSED))("refuses %s", (_name, [code, problem]) => {
    expect(findingsIn(code)).toEqual([expect.stringContaining(problem)]);
  });

  it.each(Object.entries(ACCEPTED))("accepts %s", (_name, code) => {
    expect(findingsIn(code)).toEqual([]);
  });

  it("fails when the source no longer holds what its rules look for", () => {
    const root = mkdtempSync(join(tmpdir(), "check-writes-"));
    const run = () =>
      spawnSync("node", ["tools/checks/writes/check-writes.ts", root], { encoding: "utf8" });

    try {
      expect(run().status).toBe(1);

      mkdirSync(join(root, "src"));

      for (const [path, text] of Object.entries(KERNEL)) writeFileSync(join(root, path), text);

      expect(run()).toMatchObject({ status: 0, stderr: "" });

      writeFileSync(
        join(root, "src/case.ts"),
        `${IMPORTS}export async function wipe(db) { await db.delete(looks); }`,
      );

      const refused = run();

      expect(refused.status).toBe(1);
      expect(refused.stderr).toContain("src/case.ts:4");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
