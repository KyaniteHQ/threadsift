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
    ],
    invalid: ['localStorage.setItem("a", "b");'],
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
      "function read(response) { if (!response.ok) { return refusalOf(response.status); } }",
      "async function press() { const answer = await accept(); if (answer === null) { return LOST; } }",
      WRITE + "async function press() { await revokeToken(1); }",
    ],
    invalid: [
      'function read(response) { if (!response.ok) { return { kind: "refused" }; } }',
      'async function press() { const answer = await accept(); if (answer === null || answer === "busy") { return refusalText; } }',
      'import { revokeAllTokens, changeBudget } from "../data/access-api.ts"; async function press() { await changeBudget(1, 2); }',
      'import { saveRedditAccount } from "../data/reddit-account-api.ts"; async function press(value) { await saveRedditAccount(value); }',
    ],
  },
  "gone-subject": {
    valid: [
      "callOk(del(LIMIT), `/api/notes/${id}`, { tolerates: [404] });",
      'parsedFrom("GET", `/api/notes?cursor=${cursor}`, Schema);',
    ],
    invalid: [
      "callOk(del(LIMIT), `/api/notes/${id}`);",
      'parsedFrom("GET", `/api/notes/${id}/history`, Schema);',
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
    ],
    invalid: [
      WRITE + onPress("if (!valid(id)) return; void revokeToken(id);"),
      WRITE + onPress("void revokeToken(1);"),
      WRITE + onPress("const send = async () => { await revokeToken(1); }; void send();"),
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
      "function watch(pane) { const restore = () => { if (!moved()) pane.scrollTop = 40; }; void ready.then(restore); }",
      "async function save(route, visit) { await remove(1); route.replace(HOME, visit); }",
    ],
    invalid: [
      "async function drop(route, id, nextId) { await remove(id); route.step(nextId); }",
      "async function drop(page, id) { await remove(id); page.navigate(HOME); }",
      "function useProbe() { const navigate = useNavigate(); const drop = async (id) => { await remove(id); navigate(HOME); }; }",
      "function watch(row) { void ready.then(() => { row.scrollIntoView(); }); }",
    ],
  },
  "announced-jump": {
    valid: [
      "function show(heading) { announceNavigation(heading); heading.scrollIntoView({ block: 'start' }); }",
      "function follow(card) { card.scrollIntoView({ block: 'nearest' }); }",
      "function keepRow(list, row) { if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop; }",
      "function showRow(list, row) { list.scrollTo({ top: row.offsetTop - list.clientHeight }); }",
      'import { announceNavigation as told } from "../reader/reading-place.ts"; function show(heading) { told(heading); heading.scrollIntoView(); }',
    ],
    invalid: [
      "function show(place, row) { const top = row.offsetTop; place.scroll({ top }); }",
      "const showHighlight = (mark) => { mark.scrollIntoView({ block: 'center' }); };",
      "function show(heading) { heading.scrollIntoView(); announceNavigation(heading); }",
    ],
  },
  "answered-filters": {
    valid: [
      "function headOf(list, query) { return list.status === 'ready' ? wordsFor(list.counts, list.filters) : ''; }",
      "function shows(list, query) { return list.status === 'ready' && readFor(list, query); }",
    ],
    invalid: [
      "function headOf(page, topicQuery) { return page.status === 'ready' ? `${wordsFor(page.rows.length, topicQuery)}` : ''; }",
      "function headOf(list, sort) { if (list.status === 'ready') { return wordsFor(list, sort); } return ''; }",
    ],
  },
  "refused-press": {
    valid: [
      "function save() { if (name === '') { clear(); field.fail(REQUIRED); return; } run('saving', send); }",
      "async function save() { if (name === '') { fail(REQUIRED); return; } await send(name); }",
    ],
    invalid: [
      "function useSave() { const { run: execute } = useActionFlow(TEXTS); return () => { if (name === '') { mark(REQUIRED); return; } execute('saving', send); }; }",
      "const save = useCallback(() => { if (name === '') { field.fail(REQUIRED); return; } run('saving', send); }, []);",
      "function test() { if (!parsed.success) { failAddress(WRONG); return; } fail(null); run('testing', () => send(parsed.data)); }",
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
  "ignored-outcome": {
    valid: [
      "async function save(reload: () => Promise<Rows | null>) { const rows = await reload(); return rows; }",
      "async function save(reload: () => Promise<void>) { await reload(); }",
      "async function save(reload: () => Promise<Rows | null>) { await reload(); return failure(REFUSED); }",
    ],
    invalid: [
      "async function save({ reload }: Readonly<{ reload: () => Promise<Rows | null> }>) { await reload(); }",
      "const reload = useCallback(async (): Promise<Outcome> => FAILED, []); async function save() { await reload(); }",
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
  ["web/src/reader/reading-place.ts", /export function announceNavigation\(/u],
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
