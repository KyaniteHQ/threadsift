import { stateOwnerRule } from "../tools/checks/lint/state-owner.ts";
import { inRepository, tester } from "./lint-cases.ts";

const inX = inRepository("src/features/x/core/x-redigest.ts");
const inThread = inRepository("src/features/item/core/thread-removal.ts");

const throughSchema = `import { threads } from "../../../core/schema/schema.ts";
db.delete(threads);`;
const throughParameter = "function dropped(db, table) { return db.delete(table); }";
const throughRawSql = "db.run(sql`delete from threads`);";
const throughRawText = 'db.run(sql.raw("delete from threads"));';
const outsideSchema = `const mine = sqliteTable("mine", {});
db.delete(mine);`;
const inRestore = inRepository("src/features/backup/core/restore-rows.ts");
const throughTables = `import { threads } from "../../../core/schema/thread-tables.ts";
db.delete(threads);`;

tester.run("state-owner", stateOwnerRule, {
  valid: [
    {
      code: "sql`with gone as (select 1) select * from gone where updated_at > 1`;",
      filename: inX,
    },
    { code: "const held = new Map(); held.delete(key); held.get(name);", filename: inX },
    { code: throughSchema, filename: inThread },
    { code: throughTables, filename: inThread },
    { code: throughParameter, filename: inRestore },
    { code: throughRawSql, filename: inRestore },
    { code: "files.delete(doomed); sql`updated_at > 1`;", filename: inX },
  ],
  invalid: [
    {
      code: throughSchema,
      filename: inX,
      errors: [{ messageId: "owner" }],
    },
    {
      code: throughTables,
      filename: inX,
      errors: [{ messageId: "owner" }],
    },
    { code: throughParameter, filename: inX, errors: [{ messageId: "unnamed" }] },
    {
      code: "function dropped(ports, table) { return ports.db.delete(table); }",
      filename: inX,
      errors: [{ messageId: "unnamed" }],
    },
    { code: 'db.run("delete from threads");', filename: inX, errors: [{ messageId: "raw" }] },
    { code: outsideSchema, filename: inX, errors: [{ messageId: "unnamed" }] },
    { code: throughRawSql, filename: inX, errors: [{ messageId: "raw" }] },
    { code: throughRawText, filename: inX, errors: [{ messageId: "raw" }] },
    {
      code: "function dropped(store: Database, table) { return store.delete(table); }",
      filename: inX,
      errors: [{ messageId: "unnamed" }],
    },
    {
      code: "function dropped(store: Readonly<Database>, table) { return store.delete(table); }",
      filename: inX,
      errors: [{ messageId: "unnamed" }],
    },
    {
      code: "function dropped({ db: store }: { db: Database }, table) { return store.delete(table); }",
      filename: inX,
      errors: [{ messageId: "unnamed" }],
    },
    {
      code: 'function dropped(store: Ports["db"], table) { return store.delete(table); }',
      filename: inX,
      errors: [{ messageId: "unnamed" }],
    },
    {
      code: "const { db: store } = ports; store.delete(table);",
      filename: inX,
      errors: [{ messageId: "unnamed" }],
    },
    {
      code: "const store = ports.db; store.delete(table);",
      filename: inX,
      errors: [{ messageId: "unnamed" }],
    },
    {
      code: "db.run(sql`with gone as (select 1) delete from ${table}`);",
      filename: inX,
      errors: [{ messageId: "raw" }],
    },
    {
      code: 'const text = "delete from threads"; db.run(text);',
      filename: inX,
      errors: [{ messageId: "raw" }],
    },
  ],
});
