import { join } from "node:path";

import type { Rule } from "@oxlint/plugins";
import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import { extensionWaitsRule } from "../tools/oxlint/threadsift/rules/extension-waits.ts";
import { followedMediaQueryRule } from "../tools/oxlint/threadsift/rules/followed-media-query.ts";
import { pageStateAnswersRule } from "../tools/oxlint/threadsift/rules/page-state-answers.ts";
import { pickedAnswerFieldsRule } from "../tools/oxlint/threadsift/rules/picked-answer-fields.ts";
import { stablePagePartsRule } from "../tools/oxlint/threadsift/rules/stable-page-parts.ts";
import { REPOSITORY_ROOT } from "../tools/oxlint/threadsift/shared/bindings.ts";

RuleTester.describe = (_name, run) => {
  run();
};
RuleTester.it = (name, run) => {
  it(name, run);
};

const filename = join(REPOSITORY_ROOT, "extension/entrypoints/options/pins-section.ts");
const tester = new RuleTester({
  languageOptions: { sourceType: "module", parserOptions: { lang: "ts" } },
});

function check(
  name: string,
  rule: Rule,
  valid: ReadonlyArray<string>,
  invalid: Readonly<Record<string, ReadonlyArray<string>>>,
): void {
  tester.run(name, rule, {
    valid: valid.map((code) => ({ code, filename })),
    invalid: Object.entries(invalid).map(([code, ids]) => ({
      code,
      filename,
      errors: ids.map((messageId) => ({ messageId })),
    })),
  });
}

const PAGE = `let pins = { kind: "loading" };
const begin = newestRequest();
const deferral = deferWhileWorking();
function move(next) { pins = next; render(next); }
row.append(button("Pin", press));
`;
const PRESS = `async function press() {
  if (pins.kind === "working") return;
  begin();
  move({ kind: "working" });
  settle(await sendPin());
}
function settle(answer) { move(answer); if (deferral.take()) void refresh(); }
`;
const REFRESH = `async function refresh() {
  if (pins.kind === "working") { deferral.defer(); return; }
  const isNewest = begin();
  const next = await loadPins();`;

check(
  "page-state-answers",
  pageStateAnswersRule,
  [
    `${PAGE}${PRESS}${REFRESH}
  if (isNewest()) move(next);
}`,
    `${PAGE}${PRESS}${REFRESH}
  if (!isNewest() || next === null) return;
  move(next);
}`,
    `let sending = false;
form.addEventListener("submit", () => void send());
async function send() {
  if (sending) return;
  sending = true;
  try { show(await sendPin()); } finally { sending = false; }
}`,
    'const copy = button("Copy", async () => { await navigator.clipboard.writeText(link); say(status, TEXT.copied); });',
    `const pinButton = button("Pin", () => void send());
async function send() {
  pinButton.disabled = true;
  try { show(await sendPin()); } finally { pinButton.disabled = false; }
}`,
    `let busy = false;
row.append(button("Unpin", press));
async function press() {
  if (busy) return;
  busy = true;
  await dropPin();
  busy = false;
  void load();
}
async function load() { show(await loadPins()); }
onPinsChanged(() => {
  if (busy) return;
  void load();
});`,
    `${PAGE}${PRESS}function withdraw() {
  if (pins.kind === "working") return;
  hide(section);
}
withdraw();`,
  ],
  {
    [`form.addEventListener("submit", async () => { show(await sendPin()); });`]: ["twice"],
    [`let sending = false;
const pinButton = button("Pin", () => void send());
async function send() {
  if (sending) return;
  const answer = await sendPin();
  sending = true;
  show(answer);
}`]: ["twice"],
    [`${PAGE}${PRESS.replace("  begin();\n", "")}${REFRESH}
  if (isNewest()) move(next);
}`]: ["uncounted"],
    [`${PAGE}${PRESS}${REFRESH}
  if (!isNewest()) move(next);
}`]: ["newest"],
    [`${PAGE}${PRESS}async function refresh() {
  if (pins.kind === "working") { deferral.defer(); return; }
  const next = await loadPins();
  const isNewest = begin();
  if (isNewest()) move(next);
}`]: ["newest"],
    [`${PAGE}${PRESS}async function refresh() {
  if (pins.kind === "working") return;
  const isNewest = begin();
  const next = await loadPins();
  if (isNewest()) move(next);
}`]: ["dropped"],
    [`${PAGE}${PRESS}onPinsChanged(() => {
  if (pins.kind === "working") return;
  void load();
});`]: ["dropped"],
    [`${PAGE}${PRESS}function withdraw() {
  if (pins.kind === "working") return;
  hide(section);
}
onPinsChanged(withdraw);`]: ["dropped"],
    [`let pins = [];
browser.storage.onChanged.addListener(() => { void loadPins().then((next) => { pins = next; }); });`]:
      ["newest"],
    [`${PAGE}${PRESS}async function refresh() {
  const isNewest = begin();
  const next = await loadPins();
  if (isNewest()) move(next);
}`]: ["start"],
  },
);

check(
  "extension-waits",
  extensionWaitsRule,
  [
    "const answer = await resultInTab(() => browser.scripting.executeScript({ target }), Schema, READ_DEADLINE_MS);",
    "void browser.tabs.sendMessage(tabId, { kind: 'cancel' });",
    "const answer = await resultInTab(async () => { await ready; return browser.tabs.sendMessage(id, request); }, Schema, waitMs);",
    "const answer = await readBy(browser.tabs.sendMessage(tabId, request), 4_000);",
    "const answer = await Promise.race([browser.tabs.sendMessage(tabId, request), new Promise((_, reject) => { setTimeout(reject, 4000); })]);",
    "const over = AbortSignal.timeout(waitMs); new Promise((resolve, reject) => { over.onabort = reject; port.onMessage.addListener(resolve); });",
    "const over = AbortSignal.timeout(waitMs); const refused = new Promise((_, reject) => { over.addEventListener('abort', reject); }); const answer = await Promise.race([browser.tabs.sendMessage(tabId, request), refused]);",
    "new Promise((resolve) => { const timer = setTimeout(resolve, 5000); browser.tabs.onUpdated.addListener(resolve); });",
  ],
  {
    "const answer = await browser.tabs.sendMessage(tabId, { kind: 'title' });": ["outside"],
    "const over = new AbortController(); const stopped = new Promise((_, reject) => { over.signal.addEventListener('abort', reject); });":
      ["listener"],
    "const answer = await browser.runtime.sendNativeMessage(host, request);": ["outside"],
    "const answer = await Promise.race([browser.tabs.sendMessage(tabId, request), cancelled]);": [
      "outside",
    ],
    "render(await browser.tabs.sendMessage(tabId, request), items);": ["outside"],
    "render(await browser.tabs.sendMessage(tabId, request), READ_DEADLINE_MS);": ["outside"],
    "const answer = await readBy(browser.tabs.sendMessage(tabId, request), items);": ["outside"],
    "new Promise((resolve) => { browser.tabs.onUpdated.addListener(resolve); });": ["listener"],
    "function read() { const port = browser.runtime.connect({ name }); port.onMessage.addListener(show); }":
      ["port"],
  },
);

check(
  "stable-page-parts",
  stablePagePartsRule,
  [
    `const status = element("p", { role: "status" });
const name = element("input", { id: "name", "aria-describedby": "name-hint" });
const hint = element("p", { id: "name-hint" }, "The name of the pin");
form.append(name, hint);
function render(text) { say(status, text); replaceControls(actions, heading, []); }
function refuse() {
  if (name.value === "") { name.setAttribute("aria-invalid", "true"); say(status, TEXT.noName, "warn"); }
}`,
    "function render(names) { list.replaceChildren(...names.map((name) => element('li', {}, name))); }",
    `actions.append(button("Pin", pin));
function render() {
  const held = actions.contains(document.activeElement);
  actions.hidden = true;
  if (held) heading.focus();
}`,
    `const all = element("input", { id: "all", type: "checkbox" });
const form = element("form", {}, element("label", { for: "all" }, "All"), all);`,
    "const again = button('Again', load); row.append(again); function done() { again.remove(); heading.focus(); }",
    "const color = element('input', { id: 'color' }); form.append(color); save(color.value);",
  ],
  {
    "function render(text) { root.append(element('p', { role: 'alert' }, text)); }": ["region"],
    [`function made(state) { return state.pins.map((pin) => mainButton(pin.name, open)); }
function render(state) { root.replaceChildren(heading, ...made(state)); }`]: ["focus"],
    "actions.append(button('Pin', pin)); function render(list) { actions.replaceChildren(...list); }":
      ["focus"],
    "actions.append(button('Pin', pin)); function render() { actions.hidden = true; }": ["focus"],
    "actions.append(button('Pin', pin)); function render(failed) { actions.hidden = true; if (failed) { again.focus(); } }":
      ["focus"],
    "const name = element('input', { id: 'name' }); form.append(name, element('p', { class: 'ext-hint' }, 'The name of the pin'));":
      ["hint"],
    "const name = element('input', { id: 'name' }); function send() { if (name.value === '') { say(status, TEXT.noName, 'warn'); return; } }":
      ["refusal"],
  },
);

check(
  "picked-answer-fields",
  pickedAnswerFieldsRule,
  [
    `import { PinResponseSchema } from "../../src/core/contract/pin-wire.ts";
const PinSchema = PinResponseSchema.pick({ url: true });`,
  ],
  {
    [`import { PinResponseSchema } from "../../src/core/contract/pin-wire.ts";
const pin = PinResponseSchema.safeParse(json);`]: ["whole"],
  },
);

check(
  "followed-media-query",
  followedMediaQueryRule,
  [
    "const wide = matchMedia('(min-width: 40rem)'); page.dataset.wide = String(wide.matches); wide.addEventListener('change', () => { page.dataset.wide = String(wide.matches); });",
    "function scroll() { return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'; }",
  ],
  {
    "panel.hidden = !matchMedia('(min-width: 40rem)').matches;": ["once"],
    "function open() { panel.classList.toggle('wide', window.matchMedia('(min-width: 40rem)').matches); }":
      ["once"],
    "function paint() { const dark = matchMedia('(prefers-color-scheme: dark)').matches; root.dataset.theme = dark ? 'dark' : 'light'; }":
      ["once"],
    "function Panel() { const [wide] = useState(() => matchMedia('(min-width: 40rem)').matches); return wide; }":
      ["once"],
  },
);
