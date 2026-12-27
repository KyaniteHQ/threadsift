import assert from "node:assert/strict";
import { join } from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import plugin from "../tools/oxlint/threadsift/index.ts";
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
  `function useProbe() { const [list, setList] = useState(null); ${body} }`;

const task = (body: string) =>
  `const task = useCallback<Task>(async () => { await revokeToken(1); ${body} }, []);`;

const onPress = (body: string) =>
  `function useProbe() { const press = useCallback(() => { ${body} }); }`;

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
    ],
  },
  "write-then-await": {
    valid: [
      WRITE + task("const list = await fetchTokens().catch(() => null); return outcomeOf(list);"),
      WRITE + task("try { await fetchTokens(); } catch { return NOT_REREAD; } return DONE;"),
    ],
    invalid: [WRITE + task("await fetchTokens(); return DONE;")],
  },
  "fetch-deadline": {
    valid: [
      "const limit = AbortSignal.timeout(1000); fetch(path, { signal: within(caller, limit) });",
      "function load(fetch) { return fetch(path); }",
    ],
    invalid: ["fetch(path);", "function load(signal) { return fetch(path, { signal }); }"],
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
      inHook('setList((now) => next.kind === "failed" ? now : next);'),
      'import { revokeAllTokens, changeBudget } from "../data/access-api.ts"; async function press() { await changeBudget(1, 2); }',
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
    valid: ['const state = read.kind === "ready" ? { kind: "ready", rows: read.rows } : read;'],
    invalid: [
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
    ],
    invalid: [
      READ +
        inHook(
          "const load = async (signal) => { const next = await fetchTokens(signal); if (!signal.aborted) setList(next); }; const retry = () => { setList(LOADING); };",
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
      "function Row({ busy, cancel }) { return <button aria-label={busy} onClick={cancel} />; }",
      "function Row({ busy }) { return <button disabled={busy} onClick={press} />; }",
      "function Row({ busy, open }) { return open ? <p aria-busy={busy} /> : <button onClick={press} />; }",
    ],
    invalid: ["function Row({ pending }) { return <button onClick={press} />; }"],
  },
  "single-flight": {
    valid: [
      WRITE + onPress("guard(async () => { await revokeToken(1); });"),
      WRITE + onPress("if (running.current) return; void revokeToken(1);"),
    ],
    invalid: [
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
    ],
    invalid: [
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
  "taken-ticket": {
    valid: [
      READ +
        "function more() { const signal = ticket.take(); void fetchTokens(signal).then((next) => { if (!signal.aborted) add(next); }); }",
      READ +
        "async function refresh() { const signal = ticket.current(); const next = await fetchTokens(signal); if (!signal.aborted) add(next); }",
    ],
    invalid: [
      READ +
        "function more() { const mine = ticket.current; void fetchTokens().then((next) => { if (ticket.current === mine) add(next); }); }",
    ],
  },
  "late-navigation": {
    valid: [
      "function useProbe() { const { leave } = useRoute(); const drop = async (id) => { await remove(id); if (opened.current === id) leave(); }; }",
      "function watch(pane) { const restore = () => { if (!moved()) pane.scrollTop = 40; }; void ready.then(restore); }",
    ],
    invalid: [
      "function useProbe() { const navigate = useNavigate(); const drop = async (id) => { await remove(id); navigate(HOME); }; }",
      "function watch(row) { void ready.then(() => { row.scrollIntoView(); }); }",
    ],
  },
  "announced-jump": {
    valid: [
      "function show(heading) { announceNavigation(heading); heading.scrollIntoView({ block: 'start' }); }",
      "function follow(card) { card.scrollIntoView({ block: 'nearest' }); }",
      "function keepRow(list, row) { list.scrollTo({ top: row.offsetTop }); }",
    ],
    invalid: [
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
    invalid: ['const [notice] = useState(() => new URLSearchParams(location.search).get("done"));'],
  },
} as const;

const ASKS = /\b(?:changeBudget|fetchSession|fetchTokens|revokeToken)\b/u;

it("knows each rule that a form names", () => {
  assert.deepEqual(
    Object.keys(FORMS).filter((name) => !(name in PROBES)),
    [],
  );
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
