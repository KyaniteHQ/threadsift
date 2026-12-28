import { join } from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import { canonicalNumberRule } from "../tools/oxlint/threadsift/rules/canonical-number.ts";
import { listedFileDeletesRule } from "../tools/oxlint/threadsift/rules/listed-file-deletes.ts";
import { regexLettersRule } from "../tools/oxlint/threadsift/rules/regex-letters.ts";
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
    passes("const counts = new Map(); const count = Number(counts.get(id) ?? 0);"),
    passes("CanonicalNumberTextSchema.parse(query.get('page'));"),
    passes(String.raw`z.string().regex(/^\d+$/u).transform(Number);`),
    passes("const year = Number(digits);"),
    passes(
      String.raw`const raw = query.get('page') ?? ''; const page = /^\d+$/u.test(raw) ? Number(raw) : 1;`,
    ),
  ],
  invalid: [
    fails(
      "const raw = query.get('page'); const page = Number(raw); if (/^[1-9]$/u.test(raw)) use(page);",
      "bare",
    ),
    fails("const Page = z.object({ part: z.coerce.number().int() });", "coerce"),
    fails("const Shown = z.object({ full: z.coerce.boolean() });", "coerce"),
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
    passes(
      "async function sweep(files) { const { keys } = await files.list('items/', null, 9); await files.delete(keys.filter((key) => itemFileOf(key) !== null)); }",
    ),
    passes(
      "async function end(ports, rows) { await deletedFilesQuietly(ports, 1, rows.map(({ key }) => key)); }",
    ),
    passes("async function end(files, rows) { await files.delete(rows.map(({ key }) => key)); }"),
    passes(
      "async function sweep(files, kept) { const page = await files.list('items/', null, 9); const own = page.keys.filter((key) => isImageKey(key)); await files.delete(own.filter((key) => !kept.has(key))); }",
    ),
    passes("const held = new Map(); held.delete(key);"),
  ],
  invalid: [
    fails(
      "async function end({ files }, id) { const keys = await listedKeys(files, prefixOf(id)); await files.delete(keys.filter(Boolean)); }",
      "listed",
    ),
    fails(
      "async function end({ files }, id) { const folder = prefixOf(id); const keys = await listedKeys(files, folder); await files.delete(keys.filter((key) => key.startsWith(folder))); }",
      "listed",
    ),
    fails(
      "async function end({ files }, kept) { const keys = await listedKeys(files, 'items/'); await files.delete(keys.filter((key) => { return !kept.has(key); })); }",
      "listed",
    ),
    fails(
      "async function end(ports, id, kept) { const { keys } = await ports.files.list(prefixOf(id), null, 9); const gone = keys.filter((key) => !kept.has(key)); await deletedFilesQuietly(ports, id, gone); }",
      "listed",
    ),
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

tester.run("regex-letters", regexLettersRule, {
  valid: [
    passes(String.raw`const WORDS = /(?:\p{L}\p{M}*)+/gu;`),
    passes("const plain = term.normalize('NFC').replaceAll(/[İı]/gu, 'i');"),
    passes(
      "const DOTTED = /[İı]/u; const composed = term.normalize('NFKC'); DOTTED.test(composed);",
    ),
    passes(String.raw`const ID = /^[A-Za-z\d]+$/u;`),
    passes("const BUSY = /at capacity|usage limit/iu;"),
    passes(String.raw`const WORDS = /[\p{L}\p{M}]+/gu;`),
    passes(String.raw`const HAS_LETTER = /[\p{L}\p{N}]/u;`),
    passes(String.raw`const E = /é|e\u0301/gu;`),
    passes(String.raw`const Name = z.string().regex(/^[^\[\]]+$/u);`),
    passes(String.raw`const LINK = /\[[^[\]]*\]/u;`),
    passes(String.raw`const Numbered = z.string().regex(/^\[[1-9]\d*\]$/u);`),
  ],
  invalid: [
    fails(String.raw`const WORDS = /\p{L}+/gu;`, "marks"),
    fails(String.raw`const WORDS = /\p{M}?-[\p{L}]+/gu;`, "marks"),
    fails("const plain = term.replaceAll(/[İı]/gu, 'i').normalize('NFC');", "composed"),
    fails("const HANDLE = /^@[a-z_]{1,15}$/iu;", "fold"),
    fails(String.raw`const SLUG = /[^\p{L}\d]+/gu;`, "marks"),
    fails(String.raw`const SLUG = new RegExp("[^\\p{L}]+", "gu");`, "marks"),
    fails(String.raw`const NAME = /^\w+$/iu;`, "fold"),
    fails("const UMLAUT = /[äöü]/gu;", "composed"),
    fails(String.raw`const DOTTED = /\u0130/gu;`, "composed"),
    fails(String.raw`const LABEL = /^[^[\]]+$/u; const Label = z.string().regex(LABEL);`, "sets"),
  ],
});
