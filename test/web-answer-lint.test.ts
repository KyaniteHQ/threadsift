import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import plugin from "../tools/oxlint/threadsift/index.ts";
import { METHODS_WITHOUT_VISIT } from "../tools/oxlint/threadsift/rules/late-navigation.ts";
import { REPOSITORY_ROOT } from "../tools/oxlint/threadsift/shared/bindings.ts";
import { FORMS } from "./web-answer-forms.ts";

RuleTester.describe = (_name, run) => {
  run();
};
RuleTester.it = (name, run) => {
  it(name, run);
};

const filename = join(REPOSITORY_ROOT, "web/src/settings/Probe.tsx");

const REQUESTS =
  'import { changeBudget, fetchSession, fetchTokens, revokeToken } from "../data/access-api.ts";\n';

const READ = 'import { fetchTokens } from "../data/access-api.ts";\n';

const WRITE = 'import { fetchTokens, revokeToken } from "../data/access-api.ts";\n';

const inHook = (body: string) =>
  `function useProbe() { const [list, setList] = useState(null); const ticket = useTicket(); const other = useTicket(); ${body} }`;

const task = (body: string) =>
  `const task = useCallback<Task>(async () => { await revokeToken(1); ${body} }, []);`;

const onPress = (body: string) =>
  `function useProbe() { const press = useCallback(() => { ${body} }); }`;

const form = (button: string, setup = "") =>
  `function Row({ busy, press, cancel, close }) { ${setup} return <form><Submit busy={busy} />${button}</form>; }`;

const SENDING =
  "function Row({ id }) { const [sending, setSending] = useState(false); const again = async () => { setSending(true); try { await revokeToken(id); } finally { setSending(false); } }; ";

const DOORS = 'import { local, storeForBrowser, tab } from "../base/storage-change.ts"; ';

const PROBES = {
  "late-answer": {
    valid: [
      READ +
        inHook(
          "const load = async (signal) => { const next = await fetchTokens(signal); if (signal.aborted) return; setList(next); };",
        ),
      READ +
        inHook(
          "const load = async () => { const next = await fetchTokens(); setList((now) => merged(now, next)); };",
        ),
    ],
    invalid: [
      READ + inHook("const load = async () => { setList(await fetchTokens()); };"),
      READ + inHook("const load = () => { fetchTokens().then((next) => { setList(next); }); };"),
      READ +
        inHook(
          "const load = async (signal) => { try { await fetchTokens(signal); } catch { setList(FAILED); } };",
        ),
      READ +
        inHook(
          "const load = async (signal) => { const next = await fetchTokens(signal); setList(next); };",
        ),
      READ +
        inHook(
          "const load = async () => { if (valid(id)) { const next = await fetchTokens(); setList(next); } };",
        ),
      READ +
        inHook(
          "const load = async () => { const next = await fetchTokens(); if (Array.isArray(next)) setList(next); };",
        ),
      'import { fetchItem } from "../store/api.ts"; ' +
        inHook("const load = async () => { setList(await fetchItem(id)); };"),
    ],
  },
  "write-then-await": {
    valid: [
      WRITE + task("const list = await fetchTokens().catch(() => null); return outcomeOf(list);"),
      WRITE + task("try { await fetchTokens(); } catch { return NOT_REREAD; } return DONE;"),
    ],
    invalid: [
      WRITE + task("await fetchTokens(); return DONE;"),
      WRITE +
        'import type { Task as Save } from "../kit/use-settings-action.ts"; const save: Save = async () => { await revokeToken(1); await fetchTokens(); return DONE; };',
    ],
  },
  "fetch-deadline": {
    valid: [
      "const limit = AbortSignal.timeout(1000); fetch(path, { signal: within(caller, limit) });",
      "function load(fetch) { return fetch(path); }",
      "fetch(path, { ...options, signal: AbortSignal.timeout(1000) });",
      "fetch(path, { signal: AbortSignal.any([caller, AbortSignal.timeout(1000)]) });",
      "const stop = new AbortController(); setTimeout(() => { stop.abort(); }, 1000); fetch(path, { signal: stop.signal });",
    ],
    invalid: [
      "fetch(path);",
      "function load(signal) { return fetch(path, { signal }); }",
      "const options = { signal: controller.signal }; fetch(path, { signal: AbortSignal.timeout(1000), ...options });",
      "function load(caller) { return fetch(path, { signal: caller ?? AbortSignal.timeout(1000) }); }",
    ],
  },
  "followed-storage": {
    valid: [
      'sessionStorage.setItem("a", "b");',
      'localStorage.setItem("a", "b"); addEventListener("storage", changed);',
      DOORS + 'storeForBrowser(tab, "a", "b");',
      DOORS + 'storeForBrowser(local, "a", "b"); addEventListener("storage", changed);',
      DOORS + "const write = (key, text) => storeForBrowser(local, key, text);",
    ],
    invalid: [
      'localStorage.setItem("a", "b");',
      DOORS + 'storeForBrowser(local, "a", "b");',
      DOORS + "const KEY = keyFor(SORT); storeForBrowser(local, KEY, sort);",
      'import { storeInLibrary as keep } from "../data/entered-library.ts"; import { local } from "../base/storage-change.ts"; const save = (database, sort) => keep(local, database, `sort.${database}`, sort);',
    ],
  },
  "kept-import": {
    valid: [
      'const page = lazy(() => import("./Page.tsx"));',
      'const page = import("./Page.tsx").then(ready, () => FAILED);',
      'async function load() { return await import("./Page.tsx"); }',
    ],
    invalid: ['const page = import("./Page.tsx");', 'void import("./Page.tsx").then(ready);'],
  },
  "one-pass-fill": {
    valid: [
      'text.replaceAll(/MARK_[a-z]+/gu, (_, name) => values[name] ?? "");',
      'text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");',
      "text.replace(MARKS, (mark) => mark.toLowerCase()).replace(MARKS, (mark) => mark.trim());",
    ],
    invalid: [
      'text.replace("{a}", a).replace("{b}", b);',
      "for (const [name, value] of pairs) { text = text.replaceAll(name, value); }",
    ],
  },
  "whole-answer": {
    valid: [
      WRITE + "async function press() { await revokeToken(1); }",
      "async function send() { const response = await ask(); if (!response.ok) return refusalOf(response); return parsed(response); }",
      "async function send() { const response = await ask(); if (!response.ok) throw new Refused(response.status); return parsed(response); }",
      "async function send() { const response = await ask(); if (response.status === 412) return CHANGED; if (!response.ok) return 'failed'; return parsed(response); }",
      "async function send() { const response = await ask(); if (response.status === 201) return { added: true, item }; return { added: false, item }; }",
      "async function send() { const response = await ask(); if (response.status === 412) return CHANGED; switch (response.status) { case 200: return parsed(response); default: return 'failed'; } }",
      "function valid(result: { ok: boolean }) { return result.ok; }",
      "function read(value) { const checked = check(value); if (!checked.ok) return 'bad'; return checked.value; }",
      "async function send() { const response = await ask(); if (response.status >= 500) return 'unreachable'; if (!response.ok) return 'failed'; return parsed(response); }",
      "async function send() { const response = await ask(); if (response.status >= 400 && response.status < 500) return 'bad-input'; if (response.status >= 300) return 'failed'; return parsed(response); }",
    ],
    invalid: [
      "async function send() { const response = await ask(); if (!response.ok) return { kind: 'rejected' }; return parsed(response); }",
      "async function send() { const response = await ask(); if (!response.ok) throw new Error('refused'); return parsed(response); }",
      "async function send() { const response = await ask(); if (response.status !== 200) return REJECTED; return parsed(response); }",
      "async function send() { const response = await ask(); return response.ok ? { kind: 'saved' } : { kind: 'failed' }; }",
      "async function send() { const response = await ask(); return response.ok; }",
      "async function send() { const response = await ask(); const sent = response.status === 204; return sent; }",
      "async function send() { const response = await ask(); const fine = response.ok; if (!fine) return 'failed'; return parsed(response); }",
      "async function send() { const answer = await ask(); if (answer.response.ok) return parsed(answer); return 'failed'; }",
      "async function send() { const response = await ask(); switch (response.status) { case 200: return parsed(response); default: return 'failed'; } }",
      "async function send() { const response = await ask(); if (response.ok) { if (response.status === 201) seen(); return parsed(response); } return 'failed'; }",
      "async function send() { const response = await ask(); if (!response.ok) return 'failed'; if (response.status === 201) return added(); return parsed(response); }",
      "async function send() { const response = await ask(); log(response.status); if (!response.ok) return 'failed'; return parsed(response); }",
      "async function send() { const got = await fetch(PLACE); return got.ok; }",
      "function send(got: Response) { return got.ok; }",
      "async function send() { const response = await ask(); const refused = !(response.status >= 200 && response.status < 300); if (refused) return 'refused'; return 'deleted'; }",
      "async function send() { const response = await ask(); if (response.status < 200 || response.status > 299) return 'failed'; return parsed(response); }",
      "async function send() { const response = await ask(); if (response.status >= 400) return 'failed'; return parsed(response); }",
      "async function send() { const response = await ask(); const status = response.status; if (status !== 200) return 'failed'; return parsed(response); }",
      "const DONE = 204; async function send() { const reply = await ask(); return reply.response.status === DONE ? 'marked' : 'failed'; }",

      'import { revokeAllTokens, changeBudget } from "../data/access-api.ts"; async function press() { await changeBudget(1, 2); }',
      'import { saveRedditAccount } from "../data/reddit-account-api.ts"; async function press(value) { await saveRedditAccount(value); }',
    ],
  },
  "gone-subject": {
    valid: [
      "callOk(del(LIMIT), `/api/notes/${id}`, { tolerates: [404] });",
      "callOk(del(LIMIT), `/api/items/${id}/source`, { tolerates: [404] });",
      'callOk(del(LIMIT), "/api/github-token");',
    ],
    invalid: [
      "callOk(del(LIMIT), `/api/notes/${id}`);",
      "callOk(del(LIMIT), `/api/items/${id}/source`);",
      "callOk(del(LIMIT), `/api/notes/${id}`, { tolerates: [409] });",
    ],
  },
  "checked-ready": {
    valid: [
      'const state = read.kind === "ready" ? { kind: "ready", rows: read.rows } : read;',
      'const state = { status: "ready", rows: result.rows, tags: result.author?.tags ?? [] };',
    ],
    invalid: [
      'const now = { status: "ready", rows: read?.rows ?? [] };',
      'const rows = read.kind === "ready" ? read.rows : []; const now = { status: "ready", rows: [row, ...rows] };',
      'const state = { status: "ready", rows: read.status === "ready" ? read.rows : NONE };',
    ],
  },
  "kept-answer": {
    valid: [
      READ +
        inHook(
          "const load = async (signal) => { const next = await fetchTokens(signal); if (!signal.aborted) setList(next); }; setList((now) => failed(now));",
        ),
      inHook("setList(FAILED);"),
      READ +
        "function useDialog() { const [open, setState] = useState(true); const close = () => { setState(null); }; } " +
        "function useRows() { const [rows, setState] = useState(null); const load = async (signal) => { const next = await fetchTokens(signal); if (!signal.aborted) setState(next); }; }",
      READ +
        inHook(
          "const load = async (signal) => { const next = await fetchTokens(signal); if (!signal.aborted) setList(next); }; const clear = () => { setList(null); };",
        ),
    ],
    invalid: [
      READ +
        inHook(
          "const load = async (signal) => { const next = await fetchTokens(signal); if (!signal.aborted) setList(next); }; const retry = () => { setList(LOADING); void load(); };",
        ),
    ],
  },
  "cleared-result": {
    valid: [
      WRITE +
        inHook(
          "const [needsReset, setNeedsReset] = useState(false); const press = async () => { await revokeToken(1); setNeedsReset(true); };",
        ),
      WRITE +
        inHook(
          "const press = async () => { setList(null); await revokeToken(1); setList(DONE); };",
        ),
    ],
    invalid: [
      WRITE +
        inHook(
          "const [failed, setFailed] = useState(false); const press = async () => { setFailed(false); await revokeToken(1); setList(DONE); };",
        ),
    ],
  },
  "busy-button": {
    valid: [
      form("<button disabled={busy} onClick={press} />"),
      form("<button onClick={save} />", "const save = () => { if (!busy) add(); };"),
      form("{busy ? <p>Saving</p> : <button onClick={press} />}"),
      form(
        "{notice === null ? null : <button onClick={dismiss}>{notice}</button>}",
        'const [notice, setNotice] = useState("Saved"); const dismiss = () => { setNotice(null); };',
      ),
      "function Row({ busy, press }) { return <p title={busy}><button onClick={press} /></p>; }",
    ],
    invalid: [
      form("<button onClick={press} />"),
      form("<button onClick={cancel} />"),
      form("<div><button onClick={close}>Back</button></div>"),
    ],
  },
  "single-flight": {
    valid: [
      WRITE + onPress("guard(async () => { await revokeToken(1); });"),
      WRITE + onPress("if (running.current) return; void revokeToken(1);"),
      WRITE + SENDING + "return <button disabled={sending} onClick={() => void again()} />; }",
      WRITE + SENDING + "return <button disabled={sending} onClick={again} />; }",
      WRITE + "function useProbe() { useEffect(() => { void revokeToken(1); }, []); }",
    ],
    invalid: [
      WRITE + onPress("if (!valid(id)) return; void revokeToken(id);"),
      WRITE + onPress("void revokeToken(1);"),
      WRITE + onPress("const send = async () => { await revokeToken(1); }; void send();"),
      WRITE + SENDING + "return <button aria-disabled={sending} onClick={() => void again()} />; }",
      WRITE + SENDING + "return <button disabled={!sending} onClick={() => void again()} />; }",
      WRITE +
        'function useProbe(id) { useEffect(() => { document.addEventListener("keydown", () => { void revokeToken(id); }); }, [id]); }',
      "function useProbe(save) { const press = useCallback(() => { const send = async () => { await save(1); }; void send(); }); }",
    ],
  },
  "ticketed-state": {
    valid: [
      inHook(
        "const load = () => { if (ticket.current === mine) setList(next); }; const clear = () => { ticket.current += 1; setList(null); };",
      ),
      READ +
        inHook(
          "const refresh = async () => { const signal = ticket.current(); const next = await fetchTokens(signal); if (!signal.aborted) setList(next); };",
        ),
      READ +
        inHook(
          "const more = async () => { const signal = ticket.take(); const next = await fetchTokens(signal); if (!signal.aborted) setList((now) => [...now, next]); };",
        ),
      READ +
        inHook(
          "const sending = useRef(false); const more = async () => { if (sending.current) return; sending.current = true; const signal = ticket.current(); const next = await fetchTokens(signal); sending.current = false; if (!signal.aborted) setList((now) => [...now, next]); };",
        ),
    ],
    invalid: [
      inHook(
        "const load = () => { const signal = ticket.take(); if (!signal.aborted) setList(next); }; const clear = () => { if (ticket.current().aborted) return; setList(null); };",
      ),
      inHook(
        "const load = () => { const signal = ticket.take(); if (!signal.aborted) setList(next); }; const clear = () => { other.take(); setList(null); };",
      ),
      READ +
        inHook(
          "const more = async () => { other.take(); const signal = ticket.current(); const next = await fetchTokens(signal); if (!signal.aborted) setList((now) => [...now, next]); };",
        ),
      inHook(
        "const load = () => { if (ticket.current === mine) setList(next); }; const clear = () => { setList(null); };",
      ),
    ],
  },
  "settled-question": {
    valid: [
      WRITE +
        inHook(
          "const drop = async (id) => { await revokeToken(id); setList((now) => (now === id ? null : now)); }; return { ask: setList };",
        ),
    ],
    invalid: [
      WRITE +
        inHook(
          "const drop = async (id) => { await revokeToken(id); setList(CLOSED); }; return { ask: setList };",
        ),
    ],
  },
  "late-navigation": {
    valid: [
      "function useProbe() { const { leave } = useRoute(); const drop = async (id) => { await remove(id); if (opened.current === id) leave(); }; }",
      "async function save(route, visit) { await remove(1); route.replace(HOME, visit); }",
      "async function restore(slot, movement) { await fonts.ready; if (movement.moved()) return; slot.scrollTop = 0; }",
      "function open(section) { section.scrollIntoView(); }",
      "function show(card) { load().then((rows) => { if (opened.current === rows.id) card.scrollIntoView(); }); }",
      "async function restore(slot) { const start = slot.scrollTop; await ready(); if (slot.scrollTop !== start) return; slot.scrollTop = 0; }",
      "async function restore(slot, moved) { await ready(); if (moved.current) return; slot.scrollTop = 0; }",
      "async function restore(slot, movement) { await ready(); const gone = !movement.unmoved(); if (gone) return; slot.scrollTop = 0; }",
    ],
    invalid: [
      "async function restore(slot) { await fonts.ready; slot.scrollTop = 0; }",
      "async function restore(slot, movement) { if (movement.moved()) return; await fonts.ready; slot.scrollTop = 0; }",
      "async function restore(slot, movement) { if (!movement.moved()) { await ready(); slot.scrollTop = 0; } }",
      "async function restore(slot) { await ready(); if (!slot.current) return; slot.current.scrollTop = 0; }",
      "async function restore(slot) { await ready(); if (slot === null || document.querySelector(PANEL) !== null) return; slot.scrollTop = 0; }",
      "async function restore(slot) { await ready(); if (slot === null || !slot.isConnected) return; scrollToAnchor(slot); }",
      "async function show(card) { await load(); if (card.current !== null) card.current.scrollIntoView(); }",
      "function restore(slot) { setTimeout(() => { slot.scrollTo(0, 0); }, 300); }",
      "const jump = () => anchor.scrollIntoView(); function watch() { fontsReady().then(jump); }",
      "async function restore(slot) { await ready(); scrollToAnchor(slot); }",
      "const place = (slot) => { slot.scrollLeft += 4; }; async function restore(slot) { await ready(); place(slot); }",
      "async function restore(slot) { await ready(); requestAnimationFrame(() => { slot.scrollTop += 4; }); }",
      "async function drop(route, id, nextId) { await remove(id); route.step(nextId); }",
      "async function drop(page, id) { await remove(id); page.navigate(HOME); }",
      "function useProbe() { const navigate = useNavigate(); const drop = async (id) => { await remove(id); navigate(HOME); }; }",
    ],
  },
  "hidden-error": {
    valid: [
      "function reduce(state, event) { return event.kind === 'type' ? { ...state, error: null } : state; }",
      "const [field, setField] = useState(EMPTY); function type(value) { setField({ ...field, value, error: null }); }",
    ],
    invalid: [
      "function shownField(form, name) { const field = form[name]; return form.busy ? { ...field, error: null } : field; }",
      "function Budget({ form }) { return <Field state={{ ...form.budget, error: null }} />; }",
    ],
  },
  "named-field": {
    valid: [
      "const input = VaultInputSchema.safeParse(fields); if (!input.success) fail(input.error.issues[0]?.path[0]);",
      "function problemOf(fields) { return VaultInputSchema.safeParse(fields); }",
      "function asked(target) { const parsed = ModelListRequestSchema.safeParse(target); return parsed.success ? parsed.data : null; }",
      "const input = TokenInputSchema.safeParse({ token: value }); if (!input.success) fail(INVALID);",
      "const refusal = RefusalSchema.safeParse(body); if (!refusal.success) throw unexpected();",
      "try { send(VaultInputSchema.parse(fields)); } catch (error) { fail(fieldOf(error)); }",
    ],
    invalid: [
      "function check(fields) { const input = VaultInputSchema.safeParse(fields); return input.success ? saveObsidian(input.data) : null; }",
      "const input = VaultInputSchema.safeParse(fields); if (!input.success) setError(TEXT.invalid);",
      "const input = VaultInputSchema.safeParse(fields); if (!input.success) { console.warn(input.error.issues); setError(TEXT.invalid); }",
      "const input = VaultSchema.safeParse({ repository, branch }); if (!input.success) setError(TEXT.invalid);",
    ],
  },
  "told-storage": {
    valid: [
      "function storedTab() { return readStorage(() => sessionStorage.getItem('tab') ?? 'all', undefined); }",
    ],
    invalid: [
      "function clear() { try { localStorage.clear(); } catch { return false; } return true; }",
    ],
  },
  "pure-updater": {
    valid: [
      "const sort = useLatest(order); const [rows, setRows] = useState([]); function add(row) { const wanted = sort.current; setRows((now) => placed(now, row, wanted)); }",
      "const [page, setPage] = useState(FIRST); function show() { setPage((now) => now.current); }",
      "const reads = useRef(0); const [rows, setRows] = useState([]); function add(row) { setRows((now) => [...now, row]); reads.current += 1; }",
    ],
    invalid: [
      "const sort = useLatest(order); const [rows, setRows] = useState([]); function add(row) { setRows((now) => placed(now, row, sort.current)); }",
      "const sort = useLatest(order); const [rows, updateRows] = useState([]); function add(row) { updateRows((now) => placed(now, row, sort.current)); }",
      'import { useState as useLocal } from "react"; const [rows, setRows] = useLocal([]); function add(row) { setRows((now) => placed(now, row, sort.current)); }; const sort = useLatest(order);',
      "function add({ setRows, sort }, row) { setRows(function (now) { return sort.current === 'newest' ? [row, ...now] : [...now, row]; }); }",
    ],
  },
  "frozen-outside-value": {
    valid: [
      "const [tab, setTab] = useState(() => location.hash);",
      "const [ticket] = useState(newTicket);",
    ],
    invalid: [
      'const [notice] = useState(() => new URLSearchParams(location.search).get("done"));',
      "function arrived() { return location.hash; } const [from] = useState(arrived);",
      'import { useState as useLocal } from "react"; const [tab] = useLocal(location.hash);',
    ],
  },
} as const;

const ASKS = /\b(?:changeBudget|fetchSession|fetchTokens|revokeToken)\b/u;

it("knows each rule that a form names", () => {
  assert.deepEqual(
    Object.keys(FORMS).filter((name) => !(name in PROBES)),
    [],
  );
});

const NAMES = [
  ["web/src/kit/use-settings-action.ts", /export type Task = .*\bOutcome\b/u],
  ["web/src/kit/use-settings-action.ts", /return \{ flow, run \};/u],
  ["web/src/base/use-ticket.ts", /readonly take: [^]*readonly current: /u],
  ["web/src/base/calls.ts", /export function del\(/u],
  ["web/src/base/storage-change.ts", /export const local: StorageOf = \(\) => localStorage;/u],
  [
    "web/src/base/storage-change.ts",
    /export function storeForBrowser\(storageOf: StorageOf, key: /u,
  ],
  [
    "web/src/data/entered-library.ts",
    /export function storeInLibrary\(\s*storageOf: StorageOf,\s*database: string,\s*key: /u,
  ],
] as const;

it.each(NAMES)("finds in %s the name that a rule looks for: %s", (file, name) => {
  assert.match(readFileSync(join(REPOSITORY_ROOT, file), "utf8"), name);
});

it("knows each method of Route that no visit protects", () => {
  const text = readFileSync(join(REPOSITORY_ROOT, "web/src/base/routing.ts"), "utf8");
  const methods = text.matchAll(/^ {2}readonly (\w+): \(([^)]*)\) => void;$/gmu);
  const unprotected = [...methods].flatMap(([, name = "", given = ""]) =>
    /\bvisit\b/u.test(given) ? [] : [[name, given.split(":").length - 1]],
  );

  assert.deepEqual(Object.fromEntries(unprotected), Object.fromEntries(METHODS_WITHOUT_VISIT));
});

const tester = new RuleTester({
  languageOptions: { sourceType: "module", parserOptions: { lang: "tsx" } },
});

for (const [name, { valid, invalid }] of Object.entries(PROBES)) {
  const rule = Object.entries(plugin.rules).find(([each]) => each === name)?.[1];

  if (rule === undefined) throw new Error(`The plugin has no rule ${name}`);

  tester.run(name, rule, {
    valid: valid.map((code) => ({ code, filename })),
    invalid: [
      ...invalid,
      ...(FORMS[name] ?? []).map((code) => (ASKS.test(code) ? REQUESTS + code : code)),
    ].map((code) => ({ code, filename, errors: 1 })),
  });
}
