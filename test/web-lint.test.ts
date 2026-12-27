import { join } from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import { codeInPreRule } from "../tools/oxlint/threadsift/rules/code-in-pre.ts";
import { countedTextRule } from "../tools/oxlint/threadsift/rules/counted-text.ts";
import { focusAfterAwaitRule } from "../tools/oxlint/threadsift/rules/focus-after-await.ts";
import { focusPlaceRule } from "../tools/oxlint/threadsift/rules/focus-place.ts";
import { idReferenceRule } from "../tools/oxlint/threadsift/rules/id-reference.ts";
import { interfaceTextRule } from "../tools/oxlint/threadsift/rules/interface-text.ts";
import { keyHandlerRule } from "../tools/oxlint/threadsift/rules/key-handler.ts";
import { listMarkupRule } from "../tools/oxlint/threadsift/rules/list-markup.ts";
import { liveRegionRule } from "../tools/oxlint/threadsift/rules/live-region.ts";
import { nativeRefusalRule } from "../tools/oxlint/threadsift/rules/native-refusal.ts";
import { noGluedTextRule } from "../tools/oxlint/threadsift/rules/no-glued-text.ts";
import { noTextComparisonRule } from "../tools/oxlint/threadsift/rules/no-text-comparison.ts";
import { REPOSITORY_ROOT } from "../tools/oxlint/threadsift/shared/bindings.ts";

RuleTester.describe = (_name, run) => {
  run();
};
RuleTester.it = (name, run) => {
  it(name, run);
};

const filename = join(REPOSITORY_ROOT, "web/src/library/Sample.tsx");
const tester = new RuleTester({
  languageOptions: { sourceType: "module", parserOptions: { lang: "tsx" } },
});

const valid = (...codes: ReadonlyArray<string>) => codes.map((code) => ({ code, filename }));
const invalid = (...cases: ReadonlyArray<readonly [string, string]>) =>
  cases.map(([messageId, code]) => ({ code, filename, errors: [{ messageId }] }));

tester.run("live-region", liveRegionRule, {
  valid: valid(
    'const A = ({ text }) => <p role="alert">{text}</p>;',
    "const A = ({ busy }) => <output>{busy ? SAVING : null}</output>;",
    "const A = ({ open }) => (open ? <p>{TEXT}</p> : null);",
  ),
  invalid: invalid(
    ["mounted", 'const A = ({ error }) => <div>{error && <p role="alert">{error}</p>}</div>;'],
    [
      "mounted",
      "function A({ left }) { if (left === 0) return null; return <output>{left}</output>; }",
    ],
    ["fixed", 'const NOTE = "Saved"; const A = () => <p aria-live="polite">{NOTE}</p>;'],
    ["derived", "const A = ({ rows }) => <output>{countLabel(rows.length)}</output>;"],
  ),
});

tester.run("id-reference", idReferenceRule, {
  valid: valid(
    "const A = ({ id, open }) => <><button aria-controls={open ? id : undefined} />{open ? <div id={id} /> : null}</>;",
    "const A = ({ id }) => <><input aria-describedby={id} /><p id={id}>{HELP}</p></>;",
  ),
  invalid: invalid(
    [
      "absent",
      "const A = ({ id, error }) => <><input aria-errormessage={id} />{error === null ? null : <p id={id}>{error}</p>}</>;",
    ],
    [
      "twice",
      'const A = ({ id, text }) => <><input aria-describedby={id} /><p id={id} role="alert">{text}</p></>;',
    ],
  ),
});

tester.run("key-handler", keyHandlerRule, {
  valid: valid(
    'const close = (event) => { if (event.key !== "Escape" || event.defaultPrevented) return; leave(); };',
    'const move = (event) => { if (hasModifier(event)) return; if (event.key === "End") last(); };',
    'const send = (event) => { if (event.key === "Enter") submit(); };',
  ),
  invalid: invalid(
    ["escape", 'const close = (event) => { if (event.key === "Escape") leave(); };'],
    ["modifiers", 'const find = (event) => { if (event.key === "/") focusSearch(); };'],
    [
      "shift",
      'const move = (event) => { if (event.altKey || event.ctrlKey || event.metaKey) return; if (event.key === "PageDown") next(); };',
    ],
    ["tab", 'const trap = (event) => { if (event.key === "Tab") event.preventDefault(); };'],
  ),
});

tester.run("focus-after-await", focusAfterAwaitRule, {
  valid: valid(
    "async function save() { const watch = watchFocus(); await send(); if (watch.unmoved()) field.focus(); }",
    "async function save() { field.focus(); await send(); }",
  ),
  invalid: invalid(
    ["stolen", "async function save() { await send(); button.current?.focus(); }"],
    ["stolen", "const load = () => read().then(() => { heading.focus(); });"],
  ),
});

tester.run("focus-place", focusPlaceRule, {
  valid: valid(
    "const at = rows.findIndex((row) => row.contains(document.activeElement));",
    "const lost = document.activeElement === document.body;",
  ),
  invalid: invalid(
    ["place", "const at = [...rows].findIndex((row) => row === document.activeElement);"],
    ["place", "const at = buttons.indexOf(document.activeElement);"],
  ),
});

tester.run("native-refusal", nativeRefusalRule, {
  valid: valid(
    'const A = () => <input type="number" min={0} onInvalid={reject} aria-invalid={rejected} />;',
    'const A = () => <input type="text" value={value} onChange={change} />;',
  ),
  invalid: invalid([
    "refusal",
    "const A = () => <textarea required aria-invalid={error !== null} />;",
  ]),
});

tester.run("no-glued-text", noGluedTextRule, {
  valid: valid(
    'const A = () => <a href="/"><b>{NAME}</b>{" "}<span>{count}</span></a>;',
    "const A = () => <div>\n<span>{NAME}</span>\n<span>{count}</span>\n</div>;",
  ),
  invalid: invalid([
    "glued",
    'const A = () => <a href="/">\n<strong>{NAME}</strong>\n<small>{count}</small>\n</a>;',
  ]),
});

tester.run("no-text-comparison", noTextComparisonRule, {
  valid: valid(
    'import { LABELS } from "../base/text.ts"; const wide = LABELS[kind] === undefined;',
    'import { KINDS } from "./kinds.ts"; const saved = kind === KINDS.saved;',
  ),
  invalid: invalid(
    ["compared", 'import { NO_TITLE } from "../base/text.ts"; const bare = title === NO_TITLE;'],
    [
      "compared",
      'import { SAVE_TEXT } from "./save-text.ts"; const lost = notice.startsWith(SAVE_TEXT.failed);',
    ],
  ),
});

tester.run("counted-text", countedTextRule, {
  valid: valid(
    'const MANY = "{count} topics"; const label = (count) => plural(count, "1 topic", MANY);',
    'const DAYS = "{days} days"; const label = filled(DAYS, { days: String(LIMIT_DAYS) });',
    'const MANY = "{count} topics"; function label(count) { if (count === 1) return ONE; return filled(MANY, { count: String(count) }); }',
    'const LEFT = "{left} of {total} requests"; const label = (left, total) => filled(LEFT, { left, total });',
  ),
  invalid: invalid([
    "plural",
    'const TEXT = { found: "Found {count} saved items" }; const label = (count) => filled(TEXT.found, { count: String(count) });',
  ]),
});

tester.run("interface-text", interfaceTextRule, {
  valid: valid(
    'const TEXT = { failed: "Couldn’t confirm whether the note was saved. Your text is still in the field." };',
    'const TEXT = { wait: "Wait a few minutes, then try again." };',
    'const TEXT = { apply: "Install it in the container, then restart the container." };',
    'const TEXT = { title: "Delete this item?", stateAhead: "It is newer. It stays as it is." };',
  ),
  invalid: invalid(
    ["state", 'const TEXT = { failed: "Couldn’t move the item, so it is still in Unread." };'],
    ["duration", 'const NOTE = "An export normally takes a few seconds.";'],
    ["restart", "const HELP = `Set VAULT_PATH to the folder, then restart ${name}.`;"],
    ["heading", 'const TEXT = { listHeading: "Each row is one run. Press a row to open it." };'],
  ),
});

tester.run("code-in-pre", codeInPreRule, {
  valid: valid("const A = () => <pre>\n<code>{COMMAND}</code>\n</pre>;"),
  invalid: invalid(["code", "const A = () => <pre>{output}</pre>;"]),
});

tester.run("list-markup", listMarkupRule, {
  valid: valid(
    "const A = ({ tags }) => <ul>{tags.map((tag) => <li key={tag}>{tag}</li>)}</ul>;",
    'const A = () => <div className="bones" aria-hidden="true"><div>{LINES.map((at) => <p key={at} />)}</div></div>;',
    "const A = () => <nav><ul><li><HomeLink /></li><li><LogLink /></li><li><a href={HELP}>{HELP}</a></li></ul></nav>;",
  ),
  invalid: invalid(
    [
      "values",
      "const A = ({ scopes }) => <div>{scopes.map((scope) => <b key={scope}>{scope}</b>)}</div>;",
    ],
    ["links", "const A = () => <div><HomeLink /><LogLink /><a href={HELP}>{NAME}</a></div>;"],
  ),
});
