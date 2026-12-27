import { join } from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import { blockedSaysWhyRule } from "../tools/oxlint/threadsift/rules/blocked-says-why.ts";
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
import { noHoverTitleRule } from "../tools/oxlint/threadsift/rules/no-hover-title.ts";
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
    "const A = ({ message }) => <output>{format(message)}</output>;",
    'const A = ({ wide }) => { const note = <p role="alert">{text}</p>; return wide ? <div>{note}</div> : <main>{note}</main>; };',
  ),
  invalid: invalid(
    ["mounted", 'const A = ({ error }) => <div>{error && <p role="alert">{error}</p>}</div>;'],
    [
      "mounted",
      "function A({ left }) { if (left === 0) return null; return <output>{left}</output>; }",
    ],
    ["fixed", 'const NOTE = "Saved"; const A = () => <p aria-live="polite">{NOTE}</p>;'],
    ["derived", "const A = ({ rows }) => <output>{countLabel(rows.length)}</output>;"],

    [
      "mounted",
      'const A = ({ error }) => { const note = <p role="alert">{error}</p>; return <div>{error && note}</div>; };',
    ],
    [
      "derived",
      'const A = ({ hits }) => <div role="status">{hits === 0 ? NONE : `${String(hits)} results`}</div>;',
    ],
    ["derived", "const A = ({ rows, total }) => <output>{rows.length} of {total}</output>;"],
  ),
});

tester.run("id-reference", idReferenceRule, {
  valid: valid(
    "const A = ({ id, open }) => <><button aria-controls={open ? id : undefined} />{open ? <div id={id} /> : null}</>;",
    "const A = ({ id }) => <><input aria-describedby={id} /><p id={id}>{HELP}</p></>;",
    "const A = ({ open }) => { const id = useId(); return <>{open ? <button aria-describedby={id} /> : null}{open ? <p id={id}>{HELP}</p> : null}</>; };",
    'const A = () => { const helpId = useId(); return <><input aria-describedby={helpId} /><p id={helpId}>{HELP}</p></>; }; const B = ({ helpId, text }) => <p id={helpId} role="alert">{text}</p>;',
    'const A = ({ id, error }) => <><fieldset aria-describedby={id}><b /></fieldset><p id={id} role="alert">{error}</p></>;',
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

    [
      "absent",
      "const A = ({ open }) => { const id = useId(); const panel = open ? <div id={id} /> : null; return <><button aria-controls={id} />{panel}</>; };",
    ],
    [
      "absent",
      "function A({ error }) { const id = useId(); if (error === null) return <input aria-describedby={id} />; return <><input aria-describedby={id} /><p id={id}>{error}</p></>; }",
    ],
    [
      "absent",
      'const A = ({ error }) => <><input aria-describedby="name-error" />{error !== null && <p id="name-error">{error}</p>}</>;',
    ],
    [
      "nowhere",
      "const A = () => { const helpId = useId(); return <><input aria-describedby={helpId} /><p>{HELP}</p></>; };",
    ],
    [
      "twice",
      'import { Alert } from "../kit/Alert.tsx"; const A = ({ error }) => { const id = useId(); return <><select aria-describedby={id} /><Alert id={id} text={error} /></>; };',
    ],
    [
      "twice",
      'const Input = ({ described }) => <input aria-describedby={described} />; function Problem({ errorId, text }) { return <p id={errorId} role="alert">{text}</p>; } function Field({ error }) { const id = useId(); const errorId = `${id}-error`; return <><Input described={error === null ? undefined : errorId} /><Problem errorId={errorId} text={error} /></>; }',
    ],
  ),
});

tester.run("key-handler", keyHandlerRule, {
  valid: valid(
    'const close = (event) => { if (event.key !== "Escape" || event.defaultPrevented) return; event.preventDefault(); leave(); };',
    'const move = (event) => { if (hasModifier(event)) return; if (event.key === "End") last(); };',
    'const send = (event) => { if (event.key === "Enter") submit(); };',
    'const at = rows.find((row) => row.key === "a");',
    'const move = (event) => { if (hasModifier(event)) return; switch (event.key) { case "j": next(); break; default: } };',
  ),
  invalid: invalid(
    ["escape", 'const close = (event) => { if (event.key === "Escape") leave(); };'],
    ["modifiers", 'const find = (event) => { if (event.key === "/") focusSearch(); };'],
    [
      "shift",
      'const move = (event) => { if (event.altKey || event.ctrlKey || event.metaKey) return; if (event.key === "PageDown") next(); };',
    ],
    ["tab", 'const trap = (event) => { if (event.key === "Tab") event.preventDefault(); };'],

    [
      "escape",
      'const close = (event) => { if (event.key === "Escape" && !event.defaultPrevented) leave(); };',
    ],
    [
      "escape",
      'const A = () => <div onKeyDown={({ key }) => { if (key === "Escape") leave(); }} />;',
    ],
    [
      "modifiers",
      'const press = (event) => { switch (event.key) { case "j": next(); break; default: } };',
    ],
    [
      "modifiers",
      "const STEPS = { j: 1, k: -1 }; const press = (event) => { const step = STEPS[event.key]; if (step) move(step); };",
    ],
    ["modifiers", 'const press = (e) => { if (e.key.toLowerCase() === "o") open(); };'],
    [
      "modifiers",
      'document.addEventListener("keydown", (pressed) => { if (pressed.key === "n") next(); });',
    ],
  ),
});

tester.run("focus-after-await", focusAfterAwaitRule, {
  valid: valid(
    "async function save() { const watch = watchFocus(); await send(); if (watch.unmoved()) field.focus(); }",
    "async function save() { field.focus(); await send(); }",
    "async function save() { await send(); if (document.activeElement !== document.body) return; field.focus(); }",
  ),
  invalid: invalid(
    ["stolen", "async function save() { await send(); button.current?.focus(); }"],
    ["stolen", "const load = () => read().then(() => { heading.focus(); });"],

    [
      "stolen",
      "async function save() { await send(); if (ready) field.focus(); else if (watch.unmoved()) note(); }",
    ],
    ["stolen", "const save = () => send().catch(() => field.focus());"],
    [
      "stolen",
      "async function save() { await send(); requestAnimationFrame(() => { field.focus(); }); }",
    ],
    [
      "stolen",
      "const focusField = () => { field.focus(); }; async function save() { await send(); focusField(); }",
    ],
  ),
});

tester.run("focus-place", focusPlaceRule, {
  valid: valid(
    "const at = rows.findIndex((row) => row.contains(document.activeElement));",
    "const lost = document.activeElement === document.body;",
    "const keep = () => { if (document.activeElement === field) return; field.focus(); };",
  ),
  invalid: invalid(
    ["place", "const at = [...rows].findIndex((row) => row === document.activeElement);"],
    ["place", "const at = buttons.indexOf(document.activeElement);"],

    [
      "place",
      "const here = () => { const { activeElement } = document; return rows.indexOf(activeElement); };",
    ],
    [
      "place",
      "const isHere = (link) => link === document.activeElement; const at = links.findIndex(isHere);",
    ],
    [
      "place",
      "function here() { for (const row of rows) { if (row === document.activeElement) return row; } }",
    ],
    ["place", 'const at = rows.findIndex((row) => row.matches(":focus"));'],
  ),
});

tester.run("native-refusal", nativeRefusalRule, {
  valid: valid(
    'const A = () => <input type="number" min={0} onInvalid={reject} aria-invalid={rejected} />;',
    'const A = () => <input type="text" value={value} onChange={change} />;',
    'const A = () => <form noValidate><input type="email" required /></form>;',
  ),
  invalid: invalid(
    ["refusal", "const A = () => <textarea required aria-invalid={error !== null} />;"],
    ["refusal", 'const A = () => <input type="email" />;'],
    ["refusal", 'const A = () => <input type="text" required onInvalid={undefined} />;'],
    ["refusal", "const LIMITS = { required: true }; const A = () => <select {...LIMITS} />;"],
  ),
});

tester.run("no-glued-text", noGluedTextRule, {
  valid: valid(
    'const A = () => <a href="/"><b>{NAME}</b>{" "}<span>{count}</span></a>;',
    "const A = () => <div>\n<span>{NAME}</span>\n<span>{count}</span>\n</div>;",
    'const A = () => <button>\n<span aria-hidden="true">×</span>\n<span>{LABEL}</span>\n</button>;',
  ),
  invalid: invalid(
    [
      "glued",
      'const A = () => <a href="/">\n<strong>{NAME}</strong>\n<small>{count}</small>\n</a>;',
    ],
    ["glued", 'const A = () => <a href="/">\n<b>{NAME}</b>\n{date}\n</a>;'],
    ["glued", "const A = () => <button>\nTags\n<span>{count}</span>\n</button>;"],
    [
      "glued",
      "const A = () => <button><span aria-hidden={false}>{NAME}</span><span>{count}</span></button>;",
    ],
  ),
});

tester.run("no-text-comparison", noTextComparisonRule, {
  valid: valid(
    'import { LABELS } from "../base/text.ts"; const wide = LABELS[kind] === undefined;',
    'import { KINDS } from "./kinds.ts"; const saved = kind === KINDS.saved;',
    'const stopped = error.name === "AbortError";',
    "const same = first.title === second.title;",
  ),
  invalid: invalid(
    ["compared", 'import { NO_TITLE } from "../base/text.ts"; const bare = title === NO_TITLE;'],
    [
      "compared",
      'import { SAVE_TEXT } from "./save-text.ts"; const lost = notice.startsWith(SAVE_TEXT.failed);',
    ],

    ["compared", 'const isNew = topic.title === "Unsorted";'],
    ["compared", 'const TAG = "Read later"; const later = tags.includes(TAG);'],
    [
      "compared",
      'import { TOPIC as page } from "../base/topic-text.ts"; const own = label.toLowerCase() === page.title.toLowerCase();',
    ],
  ),
});

tester.run("counted-text", countedTextRule, {
  valid: valid(
    'const MANY = "{count} topics"; const label = (count) => plural(count, "1 topic", MANY);',
    'const DAYS = "{days} days"; const label = filled(DAYS, { days: String(LIMIT_DAYS) });',
    'const MANY = "{count} topics"; function label(count) { if (count === 1) return ONE; return filled(MANY, { count: String(count) }); }',
    'const LEFT = "{left} of {total} requests"; const label = (left, total) => filled(LEFT, { left, total });',
    'const label = (count) => `${String(count)} ${count === 1 ? "note" : "notes"}`;',
    "const label = (count) => (count > 1 ? `${String(count)} notes` : ONE);",
  ),
  invalid: invalid(
    [
      "plural",
      'const TEXT = { found: "Found {count} saved items" }; const label = (count) => filled(TEXT.found, { count: String(count) });',
    ],
    ["plural", "const label = (count) => (count > 0 ? `${String(count)} notes` : NONE);"],
    ["plural", "const A = ({ rows }) => <p>{rows.length} new links</p>;"],
    ["plural", 'const label = (count) => String(count) + " notes";'],
    [
      "plural",
      'const MANY = "{count} notes"; const label = (count) => MANY.replace("{count}", String(count));',
    ],
  ),
});

tester.run("interface-text", interfaceTextRule, {
  valid: valid(
    'const TEXT = { apply: "Install it in the container, then restart the container." };',
    'const TEXT = { title: "Delete this item?", stateAhead: "It is newer. It stays as it is." };',
    'const TEXT = { apply: "Set VAULT_PATH, then recreate the container. A restart keeps the old value." };',
  ),
  invalid: invalid(
    ["restart", "const HELP = `Set VAULT_PATH to the folder, then restart ${name}.`;"],
    ["heading", 'const TEXT = { listHeading: "Each row is one run. Press a row to open it." };'],

    [
      "restart",
      "const A = () => <p>Change <code>VAULT_PATH</code> and restart the container.</p>;",
    ],
    [
      "restart",
      'const HELP = "The port is an environment variable. Restart the container after a change.";',
    ],
    [
      "heading",
      "const A = () => <h2>Nothing is here yet. Paste a link to add the first item.</h2>;",
    ],
    [
      "heading",
      'const A = () => <Panel heading="Your tokens. Revoke the ones you do not use." />;',
    ],
  ),
});

tester.run("code-in-pre", codeInPreRule, {
  valid: valid(
    "const A = () => <pre>\n<code>{COMMAND}</code>\n</pre>;",
    "const A = () => <pre><samp>{output}</samp></pre>;",
  ),
  invalid: invalid(
    ["code", "const A = () => <pre>{output}</pre>;"],
    ["code", "const A = () => <pre children={output} />;"],
    ["code", "const A = () => <pre><span>{line}</span></pre>;"],
  ),
});

tester.run("list-markup", listMarkupRule, {
  valid: valid(
    "const A = ({ tags }) => <ul>{tags.map((tag) => <li key={tag}>{tag}</li>)}</ul>;",
    'const A = () => <div className="bones" aria-hidden="true"><div>{LINES.map((at) => <p key={at} />)}</div></div>;',
    "const A = () => <nav><ul><li><HomeLink /></li><li><LogLink /></li><li><a href={HELP}>{HELP}</a></li></ul></nav>;",
    'const A = () => <p>Read <a href="/a">{ONE}</a>, <a href="/b">{TWO}</a> or <a href="/c">{THREE}</a> first.</p>;',
    'const A = () => <p>{title.split(" ").map((word) => <span key={word}>{word}</span>)}</p>;',
  ),
  invalid: invalid(
    [
      "values",
      "const A = ({ scopes }) => <div>{scopes.map((scope) => <b key={scope}>{scope}</b>)}</div>;",
    ],
    ["links", "const A = () => <div><HomeLink /><LogLink /><a href={HELP}>{NAME}</a></div>;"],

    [
      "values",
      "const A = ({ tags }) => { const shown = tags.map((tag) => <span key={tag}>{tag}</span>); return <section aria-hidden={false}>{shown}</section>; };",
    ],
    [
      "values",
      "function chip(name) { return <em key={name}>{name}</em>; } const A = ({ names }) => <p>{names.map(chip)}</p>;",
    ],
    [
      "values",
      "const A = ({ ids }) => <footer>{ids.map((id) => <a key={id} href={id}>{id}</a>)}</footer>;",
    ],
  ),
});

tester.run("no-hover-title", noHoverTitleRule, {
  valid: [
    ...valid(
      'const A = () => <iframe title="Sign in" src={URL} />;',
      'const A = () => <Section title="Tags" />;',
      "document.title = name;",
    ),
    {
      code: "const A = () => <img alt={name} title={name} />;",
      filename,
      options: [{ allowedOn: ["img"] }],
    },
  ],
  invalid: invalid(
    ["hover", "const A = () => <img alt={name} title={name} />;"],
    ["hover", "const A = () => <time title={full}>{short}</time>;"],
    ["hover", "saveButton.title = text;"],
    ["hover", 'saveButton.setAttribute("title", text);'],
  ),
});

tester.run("blocked-says-why", blockedSaysWhyRule, {
  valid: valid(
    "const A = ({ sending }) => <button aria-disabled={sending}>{SAVE}</button>;",
    "const A = ({ why, id }) => <button aria-disabled={why !== null} aria-describedby={why === null ? undefined : id}>{SAVE}</button>;",
    "const button = (reason) => ({ label: SAVE, blocked: reason !== null, hint: reason });",
    'const step = () => ({ kind: "waiting", blocked: true });',
  ),
  invalid: invalid(
    ["silent", "const A = ({ count }) => <button disabled={count === 0}>{CLEAR}</button>;"],
    ["silent", "const button = (invalid) => ({ label: SAVE, blocked: invalid });"],
    [
      "silent",
      "const A = ({ invalid, saved, id }) => <SwapButton label={SAVE} blocked={invalid || saved} describedBy={invalid ? id : undefined} />;",
    ],
  ),
});
