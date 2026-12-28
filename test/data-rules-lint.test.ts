import { join } from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import { canonicalNumberRule } from "../tools/oxlint/threadsift/rules/canonical-number.ts";
import { listedFileDeletesRule } from "../tools/oxlint/threadsift/rules/listed-file-deletes.ts";
import { noHandCaseFoldRule } from "../tools/oxlint/threadsift/rules/no-hand-case-fold.ts";
import { racedTimerRule } from "../tools/oxlint/threadsift/rules/raced-timer.ts";
import { regexLettersRule } from "../tools/oxlint/threadsift/rules/regex-letters.ts";
import { statedGenerationRule } from "../tools/oxlint/threadsift/rules/stated-generation.ts";
import { typedJsonExtractRule } from "../tools/oxlint/threadsift/rules/typed-json-extract.ts";
import { REPOSITORY_ROOT } from "../tools/oxlint/threadsift/shared/bindings.ts";

RuleTester.describe = (_name, run) => {
  run();
};
RuleTester.it = (name, run) => {
  it(name, run);
};

const filename = join(REPOSITORY_ROOT, "src/features/item/core/example.ts");
const tester = new RuleTester({
  languageOptions: { sourceType: "module", parserOptions: { lang: "ts" } },
});
const passes = (code: string) => ({ code, filename });
const fails = (code: string, ...messageIds: ReadonlyArray<string>) => ({
  code,
  filename,
  errors: messageIds.map((messageId) => ({ messageId })),
});

tester.run("canonical-number", canonicalNumberRule, {
  valid: [
    passes("CanonicalNumberTextSchema.parse(query.get('page'));"),
    passes(String.raw`z.string().regex(/^\d+$/u).transform(Number);`),
    passes("const year = Number(digits);"),
    passes(
      String.raw`const raw = query.get('page') ?? ''; const page = /^\d+$/u.test(raw) ? Number(raw) : 1;`,
    ),
  ],
  invalid: [
    fails("const Page = z.object({ part: z.coerce.number().int() });", "coerce"),
    fails("const lines = Number(c.req.query('lines'));", "bare"),
    fails("const width = Number(localStorage.getItem('width') ?? '0');", "bare"),
    fails("const raw = c.req.query('page') ?? '1'; const page = Number.parseInt(raw, 10);", "bare"),
    fails("const page = +url.searchParams.get('page');", "bare"),
    fails("import * as zod from 'zod'; const Page = zod.coerce.number();", "coerce"),
    fails("const Page = z.string().trim().transform(Number);", "bare"),
  ],
});

tester.run("listed-file-deletes", listedFileDeletesRule, {
  valid: [
    passes("async function end(files, rows) { await files.delete(rows.map(({ key }) => key)); }"),
    passes(
      "async function sweep(files, kept) { const page = await files.list('items/', null, 9); const own = page.keys.filter((key) => isImageKey(key)); await files.delete(own.filter((key) => !kept.has(key))); }",
    ),
    passes("const held = new Map(); held.delete(key);"),
  ],
  invalid: [
    fails(
      "async function end({ files }, id) { const keys = await listedKeys(files, prefixOf(id)); await files.delete([...keys]); }",
      "listed",
    ),
    fails(
      "async function sweep(ports, kept) { const { keys } = await ports.files.list('exports/', null, 9); await ports.files.delete(keys.filter((key) => !kept.has(key))); }",
      "listed",
    ),
    fails(
      "async function end({ files }, id) { for (const key of await listedKeys(files, prefixOf(id))) await files.delete([key]); }",
      "listed",
    ),
    fails(
      "async function end({ files }) { const all = []; const page = await files.list('items/', null, 9); all.push(...page.keys); await files.delete(all); }",
      "listed",
    ),
    fails(
      "async function end(ports) { const store = ports.files; const { keys } = await store.list('items/', null, 9); await Promise.all(keys.map((key) => store.delete([key]))); }",
      "listed",
    ),
  ],
});

tester.run("no-hand-case-fold", noHandCaseFoldRule, {
  valid: [
    passes("const key = caseFold(name.normalize('NFKC'));"),
    passes("const host = address.hostname.toLowerCase();"),
  ],
  invalid: [
    fails("const key = name.trim().normalize('NFC').replaceAll(' ', '-').toUpperCase();", "key"),
    fails("const key = name.toLowerCase().normalize('NFKC');", "key"),
    fails("const plain = name.normalize('NFKC'); const key = plain.trim().toLowerCase();", "key"),
  ],
});

tester.run("raced-timer", racedTimerRule, {
  valid: [
    passes("await Promise.race([work(), setTimeout(WAIT_MS, undefined, { signal })]);"),
    passes("await Promise.race([work(), expired]);"),
  ],
  invalid: [
    fails("await Promise.any([read(), setTimeout(READ_MS, null)]);", "pending"),
    fails("const late = setTimeout(READ_MS); await Promise.race([read(), late]);", "pending"),
    fails(
      "await Promise.race([read(), wait(READ_MS)]); function wait(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }",
      "pending",
    ),
    fails(
      "import { setTimeout as wait } from 'node:timers/promises'; await Promise.race([read(), wait(READ_MS).then(() => null)]);",
      "pending",
    ),
    fails(
      "await Promise.race([read(), timers.setTimeout(READ_MS, null, { ref: true })]);",
      "pending",
    ),
  ],
});

tester.run("regex-letters", regexLettersRule, {
  valid: [
    passes(String.raw`const ID = /^[A-Za-z\d]+$/u;`),
    passes("const BUSY = /at capacity|usage limit/iu;"),
    passes(String.raw`const WORDS = /[\p{L}\p{M}]+/gu;`),
    passes(String.raw`const HAS_LETTER = /[\p{L}\p{N}]/u;`),
    passes(String.raw`const E = /é|e\u0301/gu;`),
    passes(String.raw`const Name = z.string().regex(/^[^\[\]]+$/u);`),
    passes(String.raw`const LINK = /\[[^[\]]*\]/u;`),
  ],
  invalid: [
    fails("const HANDLE = /^@[a-z_]{1,15}$/iu;", "fold"),
    fails(String.raw`const SLUG = /[^\p{L}\d]+/gu;`, "marks"),
    fails(String.raw`const SLUG = new RegExp("[^\\p{L}]+", "gu");`, "marks"),
    fails(String.raw`const NAME = /^\w+$/iu;`, "fold"),
    fails("const UMLAUT = /[äöü]/gu;", "composed"),
    fails(String.raw`const DOTTED = /\u0130/gu;`, "composed"),
    fails(String.raw`const LABEL = /^[^[\]]+$/u; const Label = z.string().regex(LABEL);`, "sets"),
  ],
});

tester.run("stated-generation", statedGenerationRule, {
  valid: [
    passes('db.select().from(items).leftJoin(digests, digestOn("current"));'),
    passes("db.select().from(items).leftJoin(notes, eq(notes.itemId, items.id));"),
    passes(
      "db.select().from(items).innerJoin(threads, and(eq(threads.itemId, items.id), eq(threads.generation, items.generation)));",
    ),
  ],
  invalid: [
    fails("db.select().from(items).innerJoin(threads, eq(items.id, threads.itemId));", "unstated"),
    fails("db.select().from(threads).innerJoin(items, eq(threads.itemId, items.id));", "unstated"),
    fails(
      "const own = eq(threads.itemId, items.id); db.select().from(items).leftJoin(threads, and(own, eq(threads.source, 'x')));",
      "unstated",
    ),
  ],
});

tester.run("typed-json-extract", typedJsonExtractRule, {
  valid: [
    passes(
      "sql<string | null>`case when json_type(${pages.body}, '$.name') = 'text' then json_extract(${pages.body}, '$.name') end`;",
    ),
    passes("sql<string>`json_extract(value, '$.name')`;"),
    passes("sql<number>`json_extract(${pages.body}, '$.size')`;"),
  ],
  invalid: [
    fails("sql<string>`json_extract(${pages.body}, '$.name')`;", "untyped"),
    fails("sql<string | null>`${pages.body} ->> '$.name'`;", "untyped"),
    fails(
      "const { body } = pages; const stored = pages.body; sql<string>`json_extract(${stored}, '$.name')`;",
      "untyped",
    ),
  ],
});
