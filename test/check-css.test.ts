import { expect, it } from "vitest";

import { cssProblems } from "../tools/css-rules.ts";

const problemsOf = (text: string) => cssProblems([{ path: "a.css", text }], []);

const REFUSED = [
  [".card { overflow: hidden }", "Use clip"],
  [".card { overflow-x: hidden }", "Use clip"],
  [".row { overflow-x: auto; overflow-y: clip }\n.card { overflow-y: hidden }", "Use clip"],
  [".hero { --tall: 50VH }", "Use dvh"],
  [".tab { transition: ease 0.2s }", "Theme switch"],
  [".tab { transition-property: opacity, stroke }", "Theme switch"],
  [
    '.dot::after { content: ""; background: red }\n@media (forced-colors: active) { .dot::after { width: 2px } }',
    "forced colours remove",
  ],
  [
    "@media (forced-colors: active) { .tab { forced-color-adjust: auto; background: Highlight; color: HighlightText } }",
    "forced-color-adjust",
  ],
  [".hero { height: calc(60vh - 2px) }", "Use dvh"],
  [".tab { transition: opacity 1s, background-color 1s }", "Theme switch"],
  [".tab { transition: var(--dur-fade) }", "Theme switch"],
  [".log { overflow-y: auto; scrollbar-gutter: stable }", "position: relative"],
  [".log { overflow: clip auto; position: sticky }", "scrollbar-gutter"],
  [
    ".log { container-type: inline-size; overflow-y: auto; scrollbar-gutter: stable }",
    "position: relative",
  ],
  [
    ".log { overflow-y: auto; scrollbar-gutter: stable }\n.wide .log { position: relative }",
    "position: relative",
  ],
  [
    "@media (forced-colors: active) { .tab.on { background: Mark; color: MarkText } }",
    "forced-color-adjust",
  ],
  ['.dot::after { content: ""; background: var(--muted) }', "forced colours remove"],
  [
    "@media (width < 40rem) { .nav { padding-inline: 0 } }\n.nav { color: red; padding: 1rem }",
    "a.css:2 sets it again",
  ],
  [
    ".key:disabled { opacity: 0.5 }\n.key-ok:active { opacity: 1 }",
    "while the control is disabled",
  ],
  ['.tab[aria-selected="true"] { box-shadow: 0 2px red }', "marks this state"],
  [".wide .tab.on { background: red }\n.tall .tab.on { border-color: red }", "marks this state"],
  [".row.unread .mark { border-color: red; background: red }", "marks this state"],
  ['.step[data-done="true"] { background: red; outline-color: blue }', "marks this state"],
  [".hint { font: 600 12PT / 1.4 serif }", "a larger font"],
  [
    ":root { --base: 15px; --note: calc(var(--base) * 1.2) }\n.note { font-size: var(--note) }",
    "a.css:2 stays the same size",
  ],
] as const;

it.each(REFUSED)("refuses %s", (text, message) => {
  expect(problemsOf(text)).toStrictEqual([expect.stringContaining(message)]);
});

const ACCEPTED = [
  ".card { overflow: clip } .measure { overflow: hidden; scrollbar-gutter: stable }",
  ".md pre { overflow-x: auto; overflow-y: clip }\n.md .folded pre { overflow-y: hidden }",
  ".hero { height: 60dvh; --vh-share: var(--vh) }",
  ".tab { transition: opacity 1s, --button-hover var(--dur-fade) }",
  ".app :is(.side, .log) { position: sticky }\n.app[data-wide] .log { overflow-y: auto; scrollbar-gutter: auto }",
  ".strip { overflow-x: auto; overflow-y: clip }",
  "@media (forced-colors: active) { .tab.on { forced-color-adjust: none; background: Mark; color: MarkText } }",
  '.dot::after { content: ""; background: red }\n@media (forced-colors: active) { .dot::after { background: CanvasText } }',
  "@media (width < 40rem) { .nav { padding: 0 } }\n.nav { color: red }\n.nav .key { padding: 1rem }",
  '/* .old { overflow: hidden } */ .quote::before { content: "{ overflow: hidden }" }',
  '.tab[aria-selected="true"] { background: red; outline: 1px solid }\n.menu[aria-expanded="true"] { background: red }',
  ".tab.on { background: red }\n@media (forced-colors: active) { .tab.on { background: Highlight } }",
  ".row.unread .mark { border-color: CanvasText; background: red }",
  ":root { --floor: 12px; --note: max(var(--floor), 0.9rem) }\n.note { font-size: var(--note) }",
  ".key:disabled { opacity: 0.5 }\n.key { &:hover:where(:not(:disabled)) { opacity: 1 } }",
];

it.each(ACCEPTED)("accepts %s", (text) => {
  expect(problemsOf(text)).toStrictEqual([]);
});

it("names the line and the whole selector of a nested rule", () => {
  expect(problemsOf(".app {\n  .card,\n  .row {\n    overflow: hidden;\n  }\n}")).toStrictEqual([
    expect.stringMatching(/^a\.css:4: \.app \.card, \.app \.row \{ overflow: hidden \}/u),
  ]);
});

it.each([
  ['<p className="truncate" />', "truncate"],
  ['<p className="phone:overflow-y-hidden!" />', "overflow-y-hidden"],
  ['<p style={{ overflowX: "hidden" }} />', "overflowX"],
  ['<p className="[overflow:hidden]" />', "overflow:hidden"],
  ["<p style={{ height: `calc(70vh - 2px)` }} />", "70vh"],
  ['const TALL = "max-h-[50vh]";', "50vh"],
  ['<p className="transition-[color,opacity]" />', "transition-"],
  ['<p style={{ transition: "background 1s" }} />', "transition"],
])("refuses %s in a component", (text, found) => {
  expect(cssProblems([], [{ path: "a.tsx", text }])).toStrictEqual([
    expect.stringContaining(`a.tsx:1: ${found}`),
  ]);
});

it("accepts the clip utilities and window units that follow the toolbars", () => {
  const text = `<p className="overflow-x-clip min-h-[40dvh] transition-opacity" style={{ height: "4svh" }} />`;

  expect(cssProblems([], [{ path: "a.tsx", text }])).toStrictEqual([]);
});
