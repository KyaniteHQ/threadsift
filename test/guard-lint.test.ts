import { boundEncryptionRule } from "../tools/checks/lint/bound-encryption.ts";
import { listedFileDeletesRule } from "../tools/checks/lint/listed-file-deletes.ts";
import { noItemInsertRule } from "../tools/checks/lint/no-item-insert.ts";
import { inRepository, tester } from "./lint-cases.ts";

const filename = inRepository("src/features/item/core/example.ts");
const passes = (code: string) => ({ code, filename });
const fails = (code: string, messageId: string) => ({ code, filename, errors: [{ messageId }] });

tester.run("no-item-insert", noItemInsertRule, {
  valid: [passes("db.insert(notes).values(row);"), passes("itemInsert(db, row);")],
  invalid: [fails("db.insert(items).values(row);", "door")],
});

tester.run("bound-encryption", boundEncryptionRule, {
  valid: [
    passes("crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, bytes);"),
    passes(
      "const algorithm = { name: 'AES-GCM', iv, additionalData: purpose }; crypto.subtle.encrypt(algorithm, key, bytes);",
    ),
    passes(
      "function seal() { const cipher = createCipheriv('aes-256-gcm', key, iv); cipher.setAAD(purpose); return cipher; }",
    ),
  ],
  invalid: [
    fails(
      "const engine = crypto.subtle; engine.encrypt({ name: 'AES-GCM', iv }, key, bytes);",
      "unbound",
    ),
    fails("crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);", "unbound"),
    fails(
      "const algorithm = { name: 'AES-GCM', iv }; crypto.subtle.encrypt(algorithm, key, bytes);",
      "unbound",
    ),
    fails(
      "crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: undefined }, key, bytes);",
      "unbound",
    ),
    fails(
      "const { subtle } = crypto; subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);",
      "unbound",
    ),
    fails("function seal() { return createCipheriv('aes-256-gcm', key, iv); }", "unbound"),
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
