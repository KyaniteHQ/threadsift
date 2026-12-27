import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { expect, it } from "vitest";

import config from "../oxlint.config.ts";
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
      "const near = (width, gap) => width - gap < 40;",
      "const waiting = (leaving) => performance.now() - leaving.at < WAIT;",
    ],
    wrong: {
      future: [
        "function fresh(now, savedAt) { const age = now - savedAt; return age <= WEEK; }",
        "const today = (now, at) => now - at < DAY;",
        "const recent = (item) => Date.now() - item.savedAt < WEEK;",
        'const old = (now, at) => { const age = now - at; return DAY > age ? "today" : "old"; };',
        'function daysOf(at, now) { return Math.round((now - at) / DAY); } const label = (at, now) => { const days = daysOf(at, now); return days < 1 ? "today" : "old"; };',
      ],
    },
  },
  "answer-before-change": {
    right: [
      "async function send() { const saved = await post(field.text); if (saved.ok) field.clear(); }",
      'async function send() { clearFailure(); const saved = await post(text); if (saved) setText(""); }',
      'function useAdd() { const [text, setText] = useState(""); const add = async () => { setText(""); try { await post(text); } catch { setText(text); } }; }',
      'function useAdd() { const [text, setText] = useState(""); const add = async () => { if (text === "x") { setText(""); return; } await post(text); }; }',
      'async function drop() { await remove(id); setText(""); }',
      'function close() { setText(""); leave(); }',
    ],
    wrong: {
      unread: [
        'async function send() { const answer = await post(text); setText(""); if (answer.kind === "refused") fail(answer); }',
        "async function send() { const answer = await post(text); field.clear(); }",
        'function send() { post(text).then((answer) => { setText(""); if (!answer.ok) fail(answer); }); }',
        'function useAdd() { const [text, setText] = useState(""); const add = async () => { try { await post(text); } finally { setText(""); } }; }',
      ],
      unsent: [
        "async function send() { name.clear(); await post(name.value); }",
        'function useAdd() { const [text, setText] = useState(""); const add = async () => { const body = text.trim(); setText(""); await post(body); }; }',
        'function useAdd() { const [text, setText] = useState(""); const add = () => { setText(""); post({ text }).then(show); }; }',
      ],
    },
  },
  "cleanup-keeps-dom": {
    right: [
      "useEffect(() => { const menu = box.current; menu.showPopover(); return () => { save(); }; }, []);",
      "useEffect(() => { const socket = open(); return () => { socket.close(); }; }, []);",
      "useEffect(() => { socketRef.current = connect(); return () => { socketRef.current.close(); }; }, []);",
    ],
    wrong: {
      early: [
        "useLayoutEffect(() => { const menu = box.current; menu.showPopover(); return () => { menu.hidePopover(); }; }, []);",
        "useEffect(() => { const menu = box.current; menu.showModal(); return () => menu.close(); }, []);",
        "useEffect(() => { const menu = box.current; menu.showModal(); const undo = () => { menu.close(); }; return undo; }, []);",
      ],
    },
  },
  "close-is-not-a-visit": {
    right: [
      'const closePanel = useCallback(() => { leave("/"); }, []);',
      'const openPanel = () => { navigate("/panel"); };',
      'const closePanel = () => { navigate("/", { replace: true }); };',
    ],
    wrong: {
      forward: [
        'const dismissSearch = useCallback(() => { navigate("/"); }, []);',
        'const onClose = () => navigate("/");',
        'function closeEdit() { const to = "/"; route.navigate(to); }',
        '<Sheet onClose={() => { navigate("/"); }} />;',
      ],
    },
  },
  "error-boundary-recovers": {
    right: [
      "class Pane extends Component { static getDerivedStateFromError() { return { failed: true }; } static getDerivedStateFromProps(next, held) { return held.at === next.at ? null : { at: next.at, failed: false }; } }",
      "class Pane extends Component { static getDerivedStateFromError() { return { failed: true }; } componentDidUpdate(before) { if (before.at !== this.props.at) this.setState({ failed: false }); } }",
    ],
    wrong: {
      stuck: [
        "class Pane extends Component { state = { failed: false }; componentDidCatch() { this.setState({ failed: true }); } }",
        "class Pane extends Component { static getDerivedStateFromError() { return { failed: true }; } componentDidUpdate() { log(); } }",
      ],
    },
  },
  "exclusive-flags": {
    right: [
      "function useCopy() { const [copied, setCopied] = useState(false); const [failed, setFailed] = useState(false); async function run() { setFailed(false); try { await copy(); setCopied(true); } catch { setCopied(false); setFailed(true); } } }",
      "function useBox() { const [open, setOpen] = useState(false); const [wide, setWide] = useState(false); function read(ok) { if (ok) { setOpen(true); } else { setWide(true); setOpen(false); } setWide(false); } }",
    ],
    wrong: {
      left: [
        "function useSend() { const [sent, setSent] = useState(false); const [refused, setRefused] = useState(false); function read(ok) { if (ok) { setRefused(false); setSent(true); } else { setRefused(true); } } }",
        "function useSend() { const [sent, setSent] = useState(false); const [refused, setRefused] = useState(false); function read(ok) { if (!ok) { setRefused(true); return; } setRefused(false); setSent(true); } }",
      ],
    },
  },
  "in-page-link": {
    right: [
      '<a href="/file.zip" download>File</a>',
      '<a href={site} target="_blank" rel="noreferrer">Site</a>',
      '<InternalLink href="/topics">Topics</InternalLink>',
      '<a href="#notes">Notes</a>',
      'const NOTES = "#notes"; const link = <a href={NOTES}>Notes</a>;',
      '<a href="mailto:me@example.com">Write</a>',
      "<a {...link}>Site</a>",
      "function Row({ to }) { const press = useInternalLink(to); return <a href={to} onClick={press}>Row</a>; }",
      '<a href="/topics" onClick={(event) => { event.preventDefault(); open(); }}>Topics</a>',
    ],
    wrong: {
      reloads: [
        '<a className="crumb" href={topic}>Topic</a>',
        '<a href="/topics" onClick={track}>Topics</a>',
        "<a href={`/topics/${key}`}>Topic</a>",
        'const LOG = "/log"; const link = <a href={LOG}>Log</a>;',
        'const props = { href: "/log" }; const link = <a {...props}>Log</a>;',
      ],
    },
  },
  "input-typing-help": {
    right: [
      '<input spellCheck={false} autoCapitalize="none" autoCorrect="off" />',
      '<input type="password" />',
      '<input type={"checkbox"} />',
      "<input {...help} />",
      "<input aria-hidden readOnly />",
      '<input type={type} {...help} spellCheck={false} autoCapitalize="none" autoCorrect="off" />',
      'const HELP = { spellCheck: false, autoCapitalize: "none", autoCorrect: "off" }; const box = <input {...HELP} />;',
    ],
    wrong: {
      silent: [
        '<input type="url" spellCheck={false} />',
        "<input aria-hidden={false} />",
        'const KIND = "search"; const box = <input type={KIND} />;',
        "const HELP = { spellCheck: false }; const box = <input {...HELP} />;",
      ],
    },
  },
  "interval-pauses-hidden": {
    right: [
      "setInterval(() => { if (!document.hidden) load(); }, 5000);",
      'setInterval(() => { const away = document.visibilityState === "hidden"; if (away) return; load(); }, 5000);',
      "setInterval(() => { setNow(Date.now()); }, 60000);",
      "usePolling(waiting, load);",
      "setTimeout(() => { load(); }, 5000);",
      'useEffect(() => { let timer = 0; const follow = () => { clearInterval(timer); if (!document.hidden) timer = setInterval(load, 5000); }; document.addEventListener("visibilitychange", follow); }, []);',
    ],
    wrong: {
      hidden: [
        "const tick = () => { load(); }; setInterval(tick, 5000);",
        "window.setInterval(load, 5000);",
        "setInterval(() => { log(document.hidden); load(); }, 5000);",
        "function poll() { load(); setTimeout(poll, 5000); }",
      ],
      endless: ["usePolling(true, load);", "const ALWAYS = true; useStatusPolling(ALWAYS, load);"],
    },
  },
  "leaving-expires": {
    right: [
      'function useOpen() { const [leaving, setLeaving] = useState(false); const back = useCallback(() => { setLeaving(false); }, []); useAfter(leaving, 5000, back); const open = () => { setLeaving(true); location.assign("/api/out"); }; }',
      "function useOpen() { const [leaving, setLeaving] = useState(false); const open = async () => { setLeaving(true); try { location.assign(await address()); } finally { setLeaving(false); } }; }",
      'function useReset() { const [done, setDone] = useState(false); const reset = async () => { await drop(); setDone(true); location.replace("/"); }; }',
      'function useOpen() { const [leaving, setLeaving] = useState(false); useLeaveExit(leaving, setLeaving); const open = () => { setLeaving(true); location.href = "/api/out"; }; }',
      'function useOpen() { const [phase, setPhase] = useState("idle"); useAfter(phase !== "idle", 5000, () => { setPhase("idle"); }); useEffect(() => { const back = (event) => { if (event.persisted) setPhase("idle"); }; addEventListener("pageshow", back); }, []); }',
    ],
    wrong: {
      stuck: [
        'function useOpen() { const [phase, send] = useReducer(reduce, "idle"); useEffect(() => { addEventListener("pageshow", (event) => { if (event.persisted) send("back"); }); }, []); }',
        'function useOpen() { const [leaving, setLeaving] = useState(false); const open = () => { setLeaving(true); window.location.assign("/api/out"); }; }',
        'function useOpen() { const [step, setStep] = useState("idle"); const open = () => { setStep("leaving"); location.href = "/api/out"; }; }',
        'function useOpen() { const [leaving, setLeaving] = useState(false); const [saved, setSaved] = useState(false); useAfter(saved, 5000, () => { setSaved(false); }); const open = () => { setLeaving(true); location.assign("/api/out"); }; }',
      ],
    },
  },
  "locked-while-sending": {
    right: [
      "<textarea required readOnly={sending} onChange={change} />",
      "<input onChange={filter} />",
      "<fieldset disabled={sending}><input required onChange={change} /></fieldset>",
      "<input required {...field} onChange={change} />",
      "<form><input readOnly={busy} onChange={change} /><button disabled={busy}>Save</button></form>",
      '<form><input onChange={change} /><button disabled={text === ""}>Save</button></form>',
    ],
    wrong: {
      open: [
        "<select required value={kind} onChange={change} />",
        "<input required aria-disabled={sending} onChange={change} />",
        "<input required disabled={false} onChange={change} />",
        "<form><input onChange={change} /><button disabled={busy}>Save</button></form>",
      ],
    },
  },
  "modal-aware-keys": {
    right: [
      'document.addEventListener("keydown", (event) => { if (event.key === "j" && document.querySelector("dialog:modal") === null) next(); });',
      'document.addEventListener("keydown", (event) => { if (topmostModal() !== null) return; if (event.key === "j") next(); });',
      'list.addEventListener("keydown", (event) => { if (event.key === "j") next(); });',
      'document.addEventListener("keydown", (event) => { if (event.key === "Escape") stop(); });',
    ],
    wrong: {
      behind: [
        'window.addEventListener("keydown", (event) => { if (event.key === "ArrowLeft") previous(); });',
        'document.addEventListener("keydown", ({ key }) => { switch (key) { case "j": next(); } });',
        'const KEYS = ["j", "k"]; const press = (event) => { if (KEYS.includes(event.key)) next(); }; document.addEventListener("keydown", press);',
        'const MOVES = { j: next, k: previous }; document.body.addEventListener("keyup", (event) => { MOVES[event.key]?.(); });',
        'document.addEventListener("keydown", (event) => { if (event.target.closest("dialog[open]")) return; if (event.code === "KeyJ") next(); });',
      ],
    },
  },
  "module-suspense": {
    right: [
      'const loading = import("./chart.ts"); let loaded = null; loading.then((view) => { loaded = view; }); function Chart() { const view = loaded ?? use(loading); return view; }',
      'const loading = import("./chart.ts"); let loaded; loading.then((view) => { loaded = view; }); function Chart() { if (loaded) return <loaded.View />; const { View } = use(loading); return <View />; }',
      "function useOpen() { return use(OpenContext); }",
      "function useHeld(context) { return use(context); }",
      "function Names({ names }) { return use(names); }",
    ],
    wrong: {
      always: [
        'const loading = import("./chart.ts"); function Chart() { const { View } = use(loading); return <View />; }',
        'const load = () => import("./chart.ts"); const loading = load(); function Chart() { return React.use(loading); }',
      ],
      loaded: [
        'const loading = import("./chart.ts"); function Chart({ shown }) { return shown ? use(loading) : null; }',
        'const loading = import("./chart.ts"); function Chart() { let shown = visible(); return shown && use(loading); }',
        'import { textReady } from "./text-module.ts"; function Body({ rich }) { return rich ? use(textReady()) : true; }',
      ],
    },
  },
  "no-clock-in-render": {
    right: [
      "function Row({ now, at }) { return since(now, at); }",
      "function useNow() { return Date.now(); }",
      "function Row() { const press = () => { send(Date.now()); }; return press; }",
      "function Row() { const [now] = useState(() => Date.now()); return now; }",
    ],
    wrong: {
      impure: [
        "function since(at) { return new Date() - at; } function Row({ at }) { return <td>{since(at)}</td>; }",
        "function Rows({ rows }) { return rows.map((row) => Date.now() - row.at); }",
        "function Rows({ rows }) { return useMemo(() => rows.filter((row) => row.at < performance.now()), [rows]); }",
        "const ageOf = (row) => window.Date.now() - row.at; function Rows({ rows }) { return rows.map(ageOf); }",
      ],
    },
  },
  "no-effect-fan-out": {
    right: [
      "useEffect(() => { for (const id of ids) scheduler.add(id); }, [ids]);",
      "useEffect(() => { names.forEach(log); }, [names]);",
      'useEffect(() => { const stops = boxes.map((box) => { box.addEventListener("scroll", follow); return () => { box.removeEventListener("scroll", follow); }; }); return () => { stops.forEach((stop) => stop()); }; }, [boxes]);',
      'useEffect(() => { const reads = ["a", "b"].map((name) => read(name)); return () => { for (const each of reads) each.stop(); }; }, [open]);',
      "useEffect(() => { const stop = new AbortController(); for (const { read } of links) void start(read, stop.signal); return () => { stop.abort(); }; }, [links]);",
    ],
    wrong: {
      fanOut: [
        "useEffect(() => { const sockets = urls.map((url) => connect(url)); return () => { for (const socket of sockets) socket.close(); }; }, [urls]);",
        "useEffect(() => { const sockets = Array.from(urls, connect); return () => sockets.forEach((socket) => socket.close()); }, [urls]);",
        "useEffect(() => { const sockets = []; for (const url of urls) sockets.push(connect(url)); return () => { sockets.forEach((socket) => { socket.close(); }); }; }, [urls]);",
        "useEffect(() => { const stop = new AbortController(); for (const id of ids) void poll(id, stop.signal); return () => { stop.abort(); }; }, [ids]);",
        'function poll(id) { document.addEventListener("visibilitychange", again); return stop; } useEffect(() => { const stops = ids.map((id) => poll(id)); return () => { for (const stop of stops) stop(); }; }, [ids]);',
      ],
    },
  },
  "no-exact-scroll": {
    right: [
      "const atTop = window.scrollY === 0;",
      "const still = Math.abs(box.scrollTop - held) < 2;",
      "let last = window.scrollY; function follow() { if (window.scrollY === last) return; last = window.scrollY; move(); }",
      "let seen = box.scrollTop; const moved = () => armed && box.scrollTop !== seen; function follow() { seen = box.scrollTop; }",
    ],
    wrong: {
      exact: [
        "const still = held === box.scrollLeft;",
        "if (box.scrollTop !== held) restore();",
        "const { scrollTop } = box; const moved = scrollTop !== held;",
        "const still = Math.round(window.scrollY) === Math.round(held);",
        "const still = pageYOffset === kept.top;",
        "let at = box.scrollTop; function follow() { if (live && box.scrollTop === at) { place(); at = box.scrollTop; } }",
      ],
    },
  },
  "no-lagging-state-ref": {
    right: [
      "function useRows() { const [rows, setRows] = useState([]); const latest = useLatest(rows); const add = (row) => { setRows((held) => [...held, row]); }; return { add, latest }; }",
      "function useRows() { const [rows, setRows] = useState([]); const latest = useLatest(rows); const add = (row) => { log(latest.current); setRows((held) => [...held, row]); }; }",
      "function useRows() { const [rows, setRows] = useState([]); const latest = useRef(rows); const add = (row) => { const next = [...latest.current, row]; latest.current = next; setRows(next); }; }",
    ],
    wrong: {
      lags: [
        "function useRows() { const [rows, setRows] = useState([]); const latest = useLatest(rows); const drop = (id) => { setRows(latest.current.filter((row) => row.id !== id)); }; return drop; }",
        "function useRows() { const [rows, setRows] = useState([]); const latest = useLatest(rows); const read = () => latest.current; const add = (row) => { setRows([...read(), row]); }; }",
        "function useRows() { const [rows, setRows] = useState([]); const latest = useRef(rows); useEffect(() => { latest.current = rows; }, [rows]); const add = (row) => { const next = [...latest.current, row]; setRows(next); }; }",
      ],
    },
  },
  "no-state-guard": {
    right: [
      "function useSend() { const [sending, setSending] = useState(false); const running = useRef(false); async function send() { if (running.current) return; running.current = true; setSending(true); await post(); } }",
      "function useOpen() { const [open, setOpen] = useState(false); const show = () => { if (open) return; setOpen(true); }; }",
    ],
    wrong: {
      late: [
        "function useRemove() { const [busy, setBusy] = useState(false); const remove = async () => { if (busy || id === null) return; setBusy(true); await drop(id); }; }",
        "function useRemove() { const [busy, setBusy] = useState(false); const remove = async () => { if (busy === true) return; setBusy(true); await drop(id); }; }",
        "function useRemove() { const [busy, setBusy] = useState(false); const blocked = busy || id === null; const remove = () => { if (!blocked) { setBusy(true); drop(id).then(show); } }; }",
        "function Remove() { const [busy, setBusy] = useState(false); const press = async () => { setBusy(true); await drop(id); }; return <button onClick={busy ? undefined : press} />; }",
      ],
    },
  },
  "no-text-key": {
    right: [
      "const all = [...new Set(names)]; all.map((name) => <li key={name}>{name}</li>);",
      "rows.map(({ id, name }) => <li key={id}>{name}</li>);",
      "kinds.map((kind) => <option key={kind}>{LABELS[kind]}</option>);",
      'const NAMES = ["a", "b"]; NAMES.map((name) => <li key={name}>{name}</li>);',
      "keyed(names).map(({ key, text }) => <li key={key}>{text}</li>);",
      "names.map((name, at) => <li key={`${at}-${name}`}>{name}</li>);",
      'const title = "One"; const box = <Box key={title}>{title}</Box>;',
      "daysOf(rows).map(([date, entries]) => <section key={date}><h3>{date}</h3></section>);",
    ],
    wrong: {
      repeats: [
        "tags.map((tag) => <span key={tag}>{tag}</span>);",
        "rows.map((row) => <li key={row.name}>{row.name}</li>);",
        "rows.map(({ text }) => <li key={`line-${text}`}><b>{text}</b></li>);",
        "rows.map((row) => { const name = row.name; return <li key={name}>{row.name.trim()}</li>; });",
        "const show = (tag) => <span key={tag}>{tag}</span>; const all = tags.map(show);",
      ],
    },
  },
  "no-wait-for-slowest": {
    right: [
      "await Promise.all([item, comments]);",
      "await Promise.all(files.map(read));",
      "await Promise.all([saveA(), saveB(), saveC()]);",
      "async function load() { const a = await readA(); const b = await readB(a); const c = await readC(b); }",
    ],
    wrong: {
      slowest: [
        "const [a, b, c] = await Promise.all([readTopics(), readLog(), readPins()]);",
        "const reads = [readTopics(), readLog(), readPins()]; const all = await Promise.all(reads);",
        "const topics = readTopics(); const all = Promise.allSettled([topics, api.fetchLog(), loadPins()]);",
        "async function load() { const a = await readTopics(); const b = await readLog(); const c = await readPins(); show(a, b, c); }",
        "const all = Promise.all([settled(fetchTopics, signal), settled(fetchLog, signal), settled(fetchPins, signal)]);",
      ],
    },
  },
  "one-path-reader": {
    right: [
      "const path = withoutTrailingSlash(location.pathname);",
      "const path = new URL(link).pathname;",
      "const { pathname } = new URL(link);",
    ],
    wrong: {
      raw: [
        'const shown = document.location.pathname.startsWith("/topics");',
        "const { pathname } = window.location;",
        "const page = window.location; const path = page.pathname;",
        "const path = new URL(window.location.href).pathname;",
      ],
    },
  },
  "paired-layout-cleanup": {
    right: [
      "function useFit(unset) { useLayoutEffect(() => { fit(); return unset; }, [unset]); }",
      "function useFit(unset) { useLayoutEffect(() => { fit(); }, [unset]); useEffect(() => { return () => { log(); }; }, [unset]); }",
      "function useHint(name) { useLayoutEffect(() => { document.documentElement.dataset.hint = name; }, []); useEffect(() => () => { delete document.documentElement.dataset.hint; }, []); }",
    ],
    wrong: {
      late: [
        "function useFit(unset) { useLayoutEffect(() => { unset(); fit(); }, [unset]); useEffect(() => () => { unset(); }, [unset]); }",
        "function useFit(unset) { useLayoutEffect(() => { unset(); fit(); }, [unset]); useEffect(() => { return () => { unset(); }; }, [unset]); }",
        "function useHint(name) { const root = document.documentElement; useLayoutEffect(() => { root.dataset.hint = name; }, [name]); useEffect(() => { return () => { delete root.dataset.hint; }; }, [name]); }",
        'function useWidth(px) { useLayoutEffect(() => { box.style.setProperty("--w", px); }, [px]); useEffect(() => { const undo = () => box.style.removeProperty("--w"); return undo; }, [px]); }',
      ],
    },
  },
  "storage-listener-reads": {
    right: [
      'useEffect(() => { const follow = () => { setTheme(read()); }; addEventListener("storage", follow); follow(); }, []);',
      'useEffect(() => { addEventListener("storage", () => { setTheme(read()); }); setTheme(read()); }, []);',
      'function subscribe(changed) { window.addEventListener("storage", changed); return () => { window.removeEventListener("storage", changed); }; }',
    ],
    wrong: {
      missed: [
        'useEffect(() => { addEventListener("storage", () => { setTheme(read()); }); }, []);',
        'useEffect(() => { const STORED = "storage"; const follow = () => { setTheme(read()); }; window.addEventListener(STORED, follow); return () => { window.removeEventListener(STORED, follow); }; }, []);',
        'useEffect(() => { setTheme(DEFAULT); addEventListener("storage", () => { setTheme(read()); }); }, []);',
      ],
    },
  },
  "timer-names-event": {
    right: [
      "function useCopied() { const [presses, setPresses] = useState(0); useAfter(presses, 900, clear); const press = () => { setPresses((count) => count + 1); }; }",
      "function useSaved() { const [saved, setSaved] = useState(false); useAfter(saved, 900, clear); const save = () => { if (saved) return; setSaved(true); }; }",
      "function Save() { const [saved, setSaved] = useState(false); useAfter(saved, 900, clear); return <button disabled={saved} onClick={() => { setSaved(true); }} />; }",
      'function useOut() { const [redirecting, setRedirecting] = useState(false); useAfter(redirecting, 900, clear); const go = () => { setRedirecting(true); location.assign("/out"); }; }',
      "function useVoice() { const [next, setNext] = useState(null); const say = useCallback(() => { speak(next); }, [next]); useAfter(next !== null, 900, say); const tell = (text) => { setNext(text); }; }",
      'function useFilters() { const [filters, setFilters] = useState(NONE); const [text, setText] = useState(""); const apply = useCallback(() => { setFilters((now) => ({ ...now, q: text })); }, [text]); useAfter(text !== filters.q, 300, apply); return { setText }; }',
    ],
    wrong: {
      repeat: [
        "function useSaved() { const [saved, setSaved] = useState(false); useAfter(saved, 900, clear); const save = () => { setSaved(true); }; }",
        "function useSaved() { const [saved, setSaved] = useState(false); useAfter(saved === true, 900, clear); const save = () => { setSaved(true); }; }",
        "function useSaid() { const [text, setText] = useState(null); const shown = text !== null; useAfter(shown, 900, clear); return { say: setText }; }",
        "function useSaved() { const [saved, setSaved] = useState(false); useEffect(() => { if (!saved) return; const timer = setTimeout(clear, 900); return () => clearTimeout(timer); }, [saved]); const save = () => { setSaved(true); }; }",
      ],
    },
  },
  "traversal-marks-itself": {
    right: [
      "function leave() { if (pending.current) return; pending.current = true; history.back(); }",
      "let pending = false; function leave() { if (!pending) { pending = true; history.back(); } }",
      "function reload() { history.go(0); }",
    ],
    wrong: {
      twice: [
        "function close() { if (opened) window.history.go(-1); }",
        "function close() { focus.current = null; history.back(); }",
        "const close = () => { if (pending.current) return; navigation.back(); };",
        "const past = window.history; const close = () => past.back();",
      ],
    },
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
      code: "window.localStorage[key] = text;",
      filename: page,
      options,
      errors: [{ messageId: "unscoped" }],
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

const RESTRICTED = "eslint/no-restricted-properties";

const webRules = new Map(
  (config.overrides ?? [])
    .filter(({ files }) => files.includes("web/src/**") || files.includes("web/**"))
    .flatMap((override) => Object.entries(override.rules ?? {})),
);

it("runs every rule of this file on the web app", () => {
  const off = Object.keys(CASES).filter((name) => webRules.get(`threadsift/${name}`) !== "error");

  expect(off).toEqual([]);
});

it("names only storage doors that exist", () => {
  const setting = webRules.get("threadsift/browser-storage");

  assert.ok(Array.isArray(setting));

  const [level, doors] = setting;

  expect(level).toBe("error");
  assert.ok(Array.isArray(doors) && doors.length > 0);
  expect(doors.filter((each) => !existsSync(join(REPOSITORY_ROOT, String(each))))).toEqual([]);
});

it("refuses classes and view transitions set past React", async () => {
  const folder = await mkdtemp(join(tmpdir(), "threadsift-lint-"));

  try {
    await writeFile(
      join(folder, "lint.json"),
      JSON.stringify({ rules: { [RESTRICTED]: webRules.get(RESTRICTED) } }),
    );
    await writeFile(
      join(folder, "probe.ts"),
      'box.classList.add("open");\ndocument.startViewTransition(change);\nlist.append(row);\n',
    );

    const printed = await new Promise<string>((resolve) => {
      execFile(
        join(REPOSITORY_ROOT, "node_modules/.bin/oxlint"),
        ["-c", join(folder, "lint.json"), "-f", "unix", folder],
        { timeout: 20_000 },
        (_error, stdout) => {
          resolve(stdout);
        },
      );
    });

    expect([...printed.matchAll(/probe\.ts:(\d+):/gu)].map(([, line]) => line)).toEqual(["1", "2"]);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
