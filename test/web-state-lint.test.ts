import assert from "node:assert/strict";
import { join } from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import plugin from "../tools/oxlint/threadsift/index.ts";
import { browserStorageRule } from "../tools/oxlint/threadsift/rules/browser-storage.ts";
import { REPOSITORY_ROOT } from "../tools/oxlint/threadsift/shared/bindings.ts";

RuleTester.describe = (_name, run) => {
  run();
};
RuleTester.it = (name, run) => {
  it(name, run);
};

interface Cases {
  readonly right: ReadonlyArray<string>;
  readonly wrong: Readonly<Record<string, ReadonlyArray<string>>>;
}

const CASES: Readonly<Record<string, Cases>> = {
  "age-has-a-floor": {
    right: [
      'function label(now, at) { const age = now - at; return age >= 0 && age < DAY ? "today" : "old"; }',
      "function label(now, at) { const age = Math.max(0, now - at); return age < DAY; }",
    ],
    wrong: {
      future: ["function fresh(now, savedAt) { const age = now - savedAt; return age <= WEEK; }"],
    },
  },
  "answer-before-change": {
    right: [
      "async function send() { const saved = await post(field.text); if (saved.ok) field.clear(); }",
      'async function send() { clearFailure(); const saved = await post(text); if (saved) setText(""); }',
    ],
    wrong: {
      unread: [
        'async function send() { const answer = await post(text); setText(""); if (answer.kind === "refused") fail(answer); }',
      ],
      unsent: ["async function send() { name.clear(); await post(name.value); }"],
      notCarried: ["async function test() { await check(address.value); token.clear(); }"],
      replaced: [
        "async function create() { setSecret(null); const made = await post(); setSecret(made.secret); }",
      ],
    },
  },
  "cleanup-keeps-dom": {
    right: [
      "useEffect(() => { const menu = box.current; menu.showPopover(); return () => { save(); }; }, []);",
      "useEffect(() => { const socket = open(); return () => { socket.close(); }; }, []);",
    ],
    wrong: {
      early: [
        "useLayoutEffect(() => { const menu = box.current; menu.showPopover(); return () => { menu.hidePopover(); }; }, []);",
      ],
    },
  },
  "close-is-not-a-visit": {
    right: [
      'const closePanel = useCallback(() => { leave("/"); }, []);',
      'const openPanel = () => { navigate("/panel"); };',
    ],
    wrong: { forward: ['const dismissSearch = useCallback(() => { navigate("/"); }, []);'] },
  },
  "deferred-compared": {
    right: [
      "function useMatches(text) { const late = useDeferredValue(text); return { rows: match(late), settled: late === text }; }",
    ],
    wrong: {
      lags: [
        "function useMatches(text) { const late = useDeferredValue(text); return match(late); }",
      ],
    },
  },
  "error-boundary-recovers": {
    right: [
      "class Pane extends Component { static getDerivedStateFromError() { return { failed: true }; } static getDerivedStateFromProps(next, held) { return held.at === next.at ? null : { at: next.at, failed: false }; } }",
    ],
    wrong: {
      stuck: [
        "class Pane extends Component { state = { failed: false }; componentDidCatch() { this.setState({ failed: true }); } }",
      ],
    },
  },
  "exclusive-flags": {
    right: [
      "function useCopy() { const [copied, setCopied] = useState(false); const [failed, setFailed] = useState(false); async function run() { setFailed(false); try { await copy(); setCopied(true); } catch { setCopied(false); setFailed(true); } } }",
    ],
    wrong: {
      left: [
        "function useSend() { const [sent, setSent] = useState(false); const [refused, setRefused] = useState(false); function read(ok) { if (ok) { setRefused(false); setSent(true); } else { setRefused(true); } } }",
      ],
    },
  },
  "in-page-link": {
    right: [
      '<a href="/file.zip" download>File</a>',
      '<a href={site} target="_blank" rel="noreferrer">Site</a>',
      '<InternalLink href="/topics">Topics</InternalLink>',
    ],
    wrong: { reloads: ['<a className="crumb" href={topic}>Topic</a>'] },
  },
  "initial-only-read": {
    right: [
      "function useDraft(read) { const [held, send] = useReducer(reduce, read); if (held.seen !== read) send(read); }",
      "const [held, send] = useReducer(reduce, EMPTY);",
    ],
    wrong: {
      once: [
        "function useDraft(read) { const [held, send] = useReducer(reduce, read); return { held, send }; }",
      ],
    },
  },
  "input-typing-help": {
    right: [
      '<input spellCheck={false} autoCapitalize="none" autoCorrect="off" />',
      '<input type="password" />',
      '<input type={type} {...help} spellCheck={false} autoCapitalize="none" autoCorrect="off" />',
    ],
    wrong: { silent: ['<input type="url" spellCheck={false} />'] },
  },
  "interval-pauses-hidden": {
    right: [
      "setInterval(() => { if (!document.hidden) load(); }, 5000);",
      "usePolling(waiting, load);",
    ],
    wrong: {
      hidden: ["const tick = () => { load(); }; setInterval(tick, 5000);"],
      endless: ["usePolling(true, load);"],
    },
  },
  "leaving-expires": {
    right: [
      'const [phase, setPhase] = useState("idle"); useAfter(phase, clear); useEffect(() => { const back = (event) => { if (event.persisted) setPhase("idle"); }; addEventListener("pageshow", back); }, []);',
    ],
    wrong: {
      stuck: [
        'const [phase, send] = useReducer(reduce, "idle"); useEffect(() => { addEventListener("pageshow", (event) => { if (event.persisted) send("back"); }); }, []);',
      ],
    },
  },
  "locked-while-sending": {
    right: [
      "<textarea required readOnly={sending} onChange={change} />",
      "<input onChange={filter} />",
    ],
    wrong: { open: ["<select required value={kind} onChange={change} />"] },
  },
  "modal-aware-keys": {
    right: [
      'document.addEventListener("keydown", (event) => { if (event.key === "j" && document.querySelector("dialog:modal") === null) next(); });',
      'list.addEventListener("keydown", (event) => { if (event.key === "j") next(); });',
    ],
    wrong: {
      behind: [
        'window.addEventListener("keydown", (event) => { if (event.key === "ArrowLeft") previous(); });',
      ],
    },
  },
  "module-suspense": {
    right: [
      "let loaded = null; function Chart() { const view = loaded ?? use(loading); return view; }",
      "function useOpen() { return use(OpenContext); }",
    ],
    wrong: {
      always: ["function Chart() { const { View } = use(loading); return <View />; }"],
      loaded: ["function Chart({ shown }) { return shown ? use(loading) : null; }"],
    },
  },
  "no-absent-match": {
    right: [
      'function sameFile(file) { const kept = readKept(); if (kept === null) return "unknown"; return kept === file ? "same" : "other"; }',
      "function visible(filter, kind) { return filter === null || filter === kind; }",
    ],
    wrong: {
      absent: [
        "function sameOwner(id) { const kept = readOwner(); return kept === undefined || id === kept; }",
      ],
    },
  },
  "no-clock-in-render": {
    right: [
      "function Row({ now, at }) { return since(now, at); }",
      "function useNow() { return Date.now(); }",
      "function Row() { const press = () => { send(Date.now()); }; return press; }",
    ],
    wrong: {
      impure: [
        "function since(at) { return new Date() - at; } function Row({ at }) { return <td>{since(at)}</td>; }",
      ],
    },
  },
  "no-collapsed-union": {
    right: [
      'const shown = kind === "sent" ? "Sent" : "Waiting";',
      'const text = name === "" ? "Untitled" : name;',
    ],
    wrong: { collapsed: ['const field = code === "name" || code === "url" ? code : "form";'] },
  },
  "no-effect-fan-out": {
    right: ["useEffect(() => { for (const id of ids) scheduler.add(id); }, [ids]);"],
    wrong: {
      fanOut: [
        "useEffect(() => { const sockets = urls.map((url) => connect(url)); return () => { for (const socket of sockets) socket.close(); }; }, [urls]);",
      ],
    },
  },
  "no-exact-scroll": {
    right: [
      "const atTop = window.scrollY === 0;",
      "const still = Math.abs(box.scrollTop - held) < 2;",
    ],
    wrong: { exact: ["const still = held === box.scrollLeft;"] },
  },
  "no-invented-fields": {
    right: ["const row = { ...record, open: false };", 'const start = { name: "", tags: [] };'],
    wrong: { invented: ["const row = { author: null, notes: [], ...record };"] },
  },
  "no-lagging-state-ref": {
    right: [
      "function useRows() { const [rows, setRows] = useState([]); const latest = useLatest(rows); const add = (row) => { setRows((held) => [...held, row]); }; return { add, latest }; }",
    ],
    wrong: {
      lags: [
        "function useRows() { const [rows, setRows] = useState([]); const latest = useLatest(rows); const drop = (id) => { setRows(latest.current.filter((row) => row.id !== id)); }; return drop; }",
      ],
    },
  },
  "no-round-to-limit": {
    right: ["const share = Math.min(BELOW_END, Math.round(at * 100));"],
    wrong: { early: ["const share = Math.min(Math.round(done / all * 100), PERCENT_MAX);"] },
  },
  "no-silent-first": {
    right: [
      "for (const { failure } of parts) show(failure);",
      "const row = rows.find((each) => each.id !== id);",
    ],
    wrong: {
      first: [
        "const problem = [one, two].find((part) => part.problem !== null).problem;",
        "const id = markedKeys(range)[0];",
      ],
    },
  },
  "no-state-guard": {
    right: [
      "function useSend() { const [sending, setSending] = useState(false); const running = useRef(false); async function send() { if (running.current) return; running.current = true; setSending(true); } }",
    ],
    wrong: {
      late: [
        "function useRemove() { const [busy, setBusy] = useState(false); const remove = async () => { if (busy || id === null) return; setBusy(true); await drop(id); }; }",
      ],
    },
  },
  "no-text-key": {
    right: [
      "const all = [...new Set(names)]; all.map((name) => <li key={name}>{name}</li>);",
      "rows.map(({ id, name }) => <li key={id}>{name}</li>);",
    ],
    wrong: { repeats: ["tags.map((tag) => <span key={tag}>{tag}</span>);"] },
  },
  "no-wait-for-slowest": {
    right: ["await Promise.all([item, comments]);", "await Promise.all(files.map(read));"],
    wrong: {
      slowest: ["const [a, b, c] = await Promise.all([readTopics(), readLog(), readPins()]);"],
    },
  },
  "one-path-reader": {
    right: [
      "const path = withoutTrailingSlash(location.pathname);",
      "const path = new URL(link).pathname;",
    ],
    wrong: { raw: ['const shown = document.location.pathname.startsWith("/topics");'] },
  },
  "paired-layout-cleanup": {
    right: ["function useFit(unset) { useLayoutEffect(() => { fit(); return unset; }, [unset]); }"],
    wrong: {
      late: [
        "function useFit(unset) { useLayoutEffect(() => { unset(); fit(); }, [unset]); useEffect(() => () => { unset(); }, [unset]); }",
      ],
    },
  },
  "reducer-reads-state": {
    right: [
      'function reduceSend(state, event) { switch (event.kind) { case "closed": return state.kind === "sending" ? state : { kind: "idle" }; } }',
    ],
    wrong: {
      blind: [
        'const sendReducer = (state, event) => { switch (event.kind) { case "closed": return { kind: "idle" }; } };',
      ],
    },
  },
  "storage-listener-reads": {
    right: [
      'useEffect(() => { const follow = () => { setTheme(read()); }; addEventListener("storage", follow); follow(); }, []);',
    ],
    wrong: {
      missed: [
        'useEffect(() => { addEventListener("storage", () => { setTheme(read()); }); }, []);',
      ],
    },
  },
  "stored-time-bounded": {
    right: [
      'const Kept = z.object({ savedAt: z.number().transform((at) => Math.min(at, Date.now())) }); parse(localStorage.getItem("kept"));',
      "const Answer = z.object({ savedAt: z.number() });",
    ],
    wrong: {
      ahead: [
        'const Kept = z.object({ hiddenUntil: z.number().int() }); parse(localStorage.getItem("kept"));',
      ],
    },
  },
  "timer-names-event": {
    right: [
      "function useCopied() { const [presses, setPresses] = useState(0); useAfter(presses, clear); const press = () => { setPresses((count) => count + 1); }; }",
    ],
    wrong: {
      repeat: [
        "function useSaved() { const [saved, setSaved] = useState(false); useAfter(saved, clear); const save = () => { setSaved(true); }; }",
      ],
    },
  },
  "traversal-marks-itself": {
    right: [
      "function leave() { if (pending.current) return; pending.current = true; history.back(); }",
    ],
    wrong: { twice: ["function close() { if (opened) window.history.go(-1); }"] },
  },
  "waiting-shows": {
    right: [
      "function Page({ ready }) { if (!ready) return <Skeleton />; return <List />; }",
      "function useList({ ready }) { if (!ready) return null; return list; }",
    ],
    wrong: { blank: ["function Page({ list }) { return list.loaded ? <List /> : null; }"] },
  },
};

const tester = new RuleTester({
  languageOptions: { sourceType: "module", parserOptions: { lang: "tsx" } },
});

const { rules } = plugin;

for (const [name, { right, wrong }] of Object.entries(CASES)) {
  const rule = Object.entries(rules).find(([each]) => each === name)?.[1];

  assert.ok(rule, `${name} is no rule`);
  tester.run(name, rule, {
    valid: [...right],
    invalid: Object.entries(wrong).flatMap(([messageId, codes]) =>
      codes.map((code) => ({ code, errors: [{ messageId }] })),
    ),
  });
}

const door = join(REPOSITORY_ROOT, "web/src/base/door.ts");
const page = join(REPOSITORY_ROOT, "web/src/app/page.ts");
const options = [["web/src/base/door.ts"]];

tester.run("browser-storage", browserStorageRule, {
  valid: [
    { code: "storage.setItem(key, text);", filename: door, options },
    { code: "storeInLibrary(key, text); cache.setItem(entry);", filename: page, options },
  ],
  invalid: [
    {
      code: 'sessionStorage.setItem("last-topic", topic);',
      filename: page,
      options,
      errors: [{ messageId: "unscoped" }],
    },
    {
      code: "localStorage.setItem(`${database}:topic`, topic);",
      filename: page,
      options,
      errors: [{ messageId: "door" }],
    },
    {
      code: "function keep() { storage.setItem(key, text); storage.removeItem(old); }",
      filename: door,
      options,
      errors: [{ messageId: "removeFirst" }],
    },
    { code: "read();", filename: door, options, errors: [{ messageId: "staleDoor" }] },
  ],
});
