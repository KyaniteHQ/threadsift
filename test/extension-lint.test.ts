import { join } from "node:path";

import type { Rule } from "@oxlint/plugins";
import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import { extensionWaitsRule } from "../tools/oxlint/threadsift/rules/extension-waits.ts";
import { followedMediaQueryRule } from "../tools/oxlint/threadsift/rules/followed-media-query.ts";
import { injectedFunctionRule } from "../tools/oxlint/threadsift/rules/injected-function.ts";
import { pageStateAnswersRule } from "../tools/oxlint/threadsift/rules/page-state-answers.ts";
import { pickedAnswerFieldsRule } from "../tools/oxlint/threadsift/rules/picked-answer-fields.ts";
import { stablePagePartsRule } from "../tools/oxlint/threadsift/rules/stable-page-parts.ts";
import { typedStorageRule } from "../tools/oxlint/threadsift/rules/typed-storage.ts";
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
`;
const PRESS = `async function press() {
  if (pins.kind === "working") return;
  begin();
  move({ kind: "working" });
  settle(await sendPin());
}
function settle(answer) { move(answer); if (deferral.take()) void refresh(); }
`;

check(
  "page-state-answers",
  pageStateAnswersRule,
  [
    `${PAGE}${PRESS}async function refresh() {
  if (pins.kind === "working") { deferral.defer(); return; }
  const isNewest = begin();
  const next = await loadPins();
  if (isNewest()) move(next);
}`,
  ],
  {
    [`${PAGE}async function press() {
  move({ kind: "working" });
  move(await sendPin());
}`]: ["start"],
    [`${PAGE}${PRESS}async function refresh() {
  if (pins.kind === "working") { deferral.defer(); return; }
  move(await loadPins());
}`]: ["newest"],
    [`${PAGE}${PRESS}async function refresh() {
  if (pins.kind === "working") return;
  const isNewest = begin();
  const next = await loadPins();
  if (isNewest()) move(next);
}`]: ["dropped"],
    [`${PAGE}function press() {
  if (pins.kind === "working") return;
  move({ kind: "working" });
  void sendPin().then(move);
}
async function refresh() {
  const isNewest = begin();
  const next = await loadPins();
  if (isNewest()) move(next);
}`]: ["overtaken", "start"],
  },
);

check(
  "extension-waits",
  extensionWaitsRule,
  [
    "const answer = await resultInTab(() => browser.scripting.executeScript({ target }), Schema, READ_DEADLINE_MS);",
    "void browser.tabs.sendMessage(tabId, { kind: 'cancel' });",
    "new Promise((resolve) => { const timer = setTimeout(resolve, 5000); browser.tabs.onUpdated.addListener(resolve); });",
  ],
  {
    "const answer = await browser.tabs.sendMessage(tabId, { kind: 'title' });": ["outside"],
    "new Promise((resolve) => { browser.tabs.onUpdated.addListener(resolve); });": ["listener"],
    "function read() { const port = browser.runtime.connect({ name }); port.onMessage.addListener(show); }":
      ["port"],
  },
);

check(
  "injected-function",
  injectedFunctionRule,
  [
    `async function titleIn(address, deadlineMs, cancelEvent) {
  const cancelled = new AbortController();
  window.addEventListener(cancelEvent, cancelled.abort.bind(cancelled));
  const signal = AbortSignal.any([AbortSignal.timeout(deadlineMs), cancelled.signal]);
  return (await fetch(address, { signal })).status;
}
browser.scripting.executeScript({ target, func: titleIn, args: [address, 5000, name] });`,
    "const LIMIT = 3; function read() { return LIMIT; }",
  ],
  {
    "const LIMIT = 3; browser.scripting.executeScript({ target, func: () => document.title.slice(LIMIT) });":
      ["outer"],
    "browser.scripting.executeScript({ target, func: () => new MutationObserver({ seen() {} }) });":
      ["callbacks"],
    "browser.scripting.executeScript({ target, func: async (url) => (await fetch(url)).status, args: [url] });":
      ["unstoppable"],
  },
);

check(
  "stable-page-parts",
  stablePagePartsRule,
  [
    `const status = element("p", { role: "status" });
const name = element("input", { id: "name" });
name.setAttribute("aria-describedby", "name-hint");
name.setAttribute("aria-invalid", "true");
function render(text) { say(status, text); replaceControls(actions, heading, []); }`,
  ],
  {
    "function render(text) { root.append(element('p', { role: 'alert' }, text)); }": ["region"],
    "function render(list) { actions.replaceChildren(...list); }": ["focus"],
    "const name = element('input', { id: 'name' }); name.setAttribute('aria-describedby', 'name-hint');":
      ["field"],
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
  "typed-storage",
  typedStorageRule,
  [
    "function write(change: StoredChange) { return browser.storage.local.set(change); }",
    "seen.set({ id: 1 }, true);",
  ],
  { "browser.storage.session.set({ lastPin: pin.id });": ["literal"] },
);

check(
  "followed-media-query",
  followedMediaQueryRule,
  [
    "const wide = matchMedia('(min-width: 40rem)'); wide.addEventListener('change', () => { page.dataset.wide = String(wide.matches); });",
    "function scroll() { return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'; }",
  ],
  { "panel.hidden = !matchMedia('(min-width: 40rem)').matches;": ["once"] },
);
