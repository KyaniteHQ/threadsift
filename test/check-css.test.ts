import { expect, it } from "vitest";

import { resolvedColor } from "../tools/check-styles-color.ts";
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
  [".hint { font: 16px/1.5em sans-serif }", "a larger font"],
  [".hint { font: 700 13px / var(--lh) serif }\n:root { --lh: 1.2rem }", "a larger font"],
  [".nav {\n@media (width < 40rem) { padding: 0 }\npadding: 1rem }", "a.css:3 sets it again"],
  [".tab { transition: 150ms ease background-color }", "Theme switch"],
  [".row button:hover { filter: brightness(1.1) }", "while the control is disabled"],
  [
    '.key:is(:disabled, [aria-disabled="true"]) { opacity: 0.5 }\n.key:hover:not([aria-disabled="true"]) { opacity: 1 }',
    "while the control is disabled",
  ],
  [".box { select:active { opacity: 1 } }", "while the control is disabled"],
  [
    "@media (prefers-reduced-motion: reduce) { .row { transition: none } }\n.app .row { transition: translate 1s }",
    "still moves",
  ],
  [
    "@media (prefers-reduced-motion: reduce) { .row, .tab { animation: none } }\n.tab.on { animation: slide 1s }",
    "still moves",
  ],
  [
    ":root { --base: 15px; --note: calc(var(--base) * 1.2) }\n.note { font-size: var(--note) }",
    "a.css:2 stays the same size",
  ],
  [".tip { opacity: 0 }\n.row:hover .tip { opacity: 1 }", "a pointer alone"],
  [".act { visibility: hidden }\n.card:hover > .act { visibility: visible }", "a pointer alone"],
  [".row { .menu { display: none } &:hover .menu { display: grid } }", "a pointer alone"],
  [".cue { clip-path: inset(50%) }\n.key:hover .cue { clip-path: none }", "a pointer alone"],
  [
    ":root { --gone: 0 }\n.tip { opacity: var(--gone) }\n.row:hover .tip { opacity: 0.9 }",
    "a pointer alone",
  ],
  [".tip { opacity: var(--shown, 0) }\n.row:hover .tip { --shown: 1 }", "a pointer alone"],
  ['.hint:hover::after { content: "More" }', "a pointer alone"],
  ['.hint::after { content: none }\n.hint:hover::after { content: "More" }', "a pointer alone"],
  [
    ".tip, .mark { display: none }\na:hover > .tip { display: block }\n.tabs:not(:has(a:hover)) a:focus-visible > .mark { display: block }",
    "a pointer alone",
  ],
  ['.hint::after { content: "" }\n.hint:hover::after { content: "More" }', "a pointer alone"],
  [".tip { opacity: 0 }\n.row:hover .action.tip { opacity: 1 }", "a pointer alone"],
  [".tip { opacity: 0 }\n.row:hover .tip.action { opacity: 1 }", "a pointer alone"],
  [
    ".row { --shown: 0 }\n.tip { opacity: var(--shown) }\n.row:hover { --shown: 1 }",
    "a pointer alone",
  ],
  [".tip { visibility: var(--see, hidden) }\n.card:hover { --see: visible }", "a pointer alone"],
  [
    ".tip { display: none }\n.row:focus-within .tip, .row:hover .tip { display: block }",
    "a pointer alone",
  ],
  [
    '.key::before { content: "Save"; display: none }\n.key:is(:hover, :has(:focus-visible))::before { display: block }',
    "a pointer alone",
  ],
  [
    '.go::after { content: "\\2192 Open"; visibility: hidden }\n.row:hover .go::after { visibility: visible }',
    "a pointer alone",
  ],
  [
    '.go::after { content: "\\2192"; position: absolute; visibility: hidden }\n.row:hover .go::after { visibility: visible }',
    "a pointer alone",
  ],
  [
    ".go::after { content: attr(data-tip); opacity: 0 }\n.row:hover .go::after { opacity: 1 }",
    "a pointer alone",
  ],
  [
    ".acts [aria-label]::after { display: none }\n.acts [aria-label]:is(:hover, :focus-visible)::after { display: block }\n.acts [aria-label]:not(:hover)::after { display: none }",
    "a pointer alone",
  ],
  [
    ".acts [aria-label]::after { display: none }\n.acts:has([aria-label]:hover) [aria-label]:not(:hover)::after { display: none }\n.acts [aria-label]:is(:hover, :focus-visible)::after { display: block }",
    "a pointer alone",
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
  ".tab { transition: 150ms ease opacity, cubic-bezier(0, 0, 1, 1) 2s 1s translate }",
  ".hint { font: 1rem/20px serif }",
  ".nav { padding: 1rem; @media (width < 40rem) { padding: 0 } }",
  ".row button:enabled:hover { filter: brightness(1.1) }",
  ".row button:hover:where(:not(:disabled)) { opacity: 1 }",
  "@media (prefers-reduced-motion: reduce) { .app .row { transition: none } }\n.row { transition: translate 1s }",
  "@media (prefers-reduced-motion: reduce) { .row { animation: none !important } }\n.app .row { animation: slide 1s }",
  "@media (prefers-reduced-motion: reduce) { .row { transition: none } }\n@media (prefers-reduced-motion: no-preference) { .app .row { transition: translate 1s } }",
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
  ".tip { opacity: 0.6 }\n.row:hover .tip { opacity: 1 }",
  ".tip { opacity: 0 }\n.row:hover .tip { opacity: 0 }",
  ".tip { display: none }\n.row[data-open] .tip { display: block }\n.row:hover .tip { color: red }",
  '.row::after { content: "x" }\n.row:hover::after { content: "y" }',
  ".tip { display: none }\n.row[data-open] .tip, .row:hover .tip { display: block }",
  '.tip { opacity: 0 }\n.key[aria-expanded="true"] + .tip { opacity: 1 }\n.key:hover + .tip { opacity: 1 }',
  ".row { --shown: 0 }\n.tip { --shown: 1; opacity: var(--shown) }\n.row:hover { --shown: 1 }",
  ".tip { display: none }\n.tabs a:hover > .tip,\n.tabs:not(:has(a:hover)) a:focus-visible > .tip { display: block }",
  '.key::after { content: "Save"; opacity: 0 }\n.key:hover::after { opacity: 1 }\n.bar:not(:has(.key:hover)) .key:focus-visible::after { opacity: 1 }',
  '.grip::after { content: ""; opacity: 0 }\n.grip:is(:hover, :focus-visible)::after { opacity: 1 }',
  ".acts [aria-label]::after { content: attr(aria-label); display: none }\n.acts [aria-label]:is(:hover, :focus-visible)::after { display: block }\n.acts:has([aria-label]:hover) [aria-label]:not(:hover)::after { display: none }",
  '.group .from::after { content: "\\2192"; margin-inline-start: auto; visibility: hidden }\n.group:is(:hover, :focus-within) .from::after { visibility: visible }',
];

it.each(ACCEPTED)("accepts %s", (text) => {
  expect(problemsOf(text)).toStrictEqual([]);
});

it("refuses a colour function with an empty argument", () => {
  expect(() => resolvedColor("light-dark(#1f2423,, #f1efe7)", {}, "dark")).toThrow(
    "the check cannot read the colour",
  );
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
  ['<p className="invisible group-hover:visible" />', "group-hover:visible"],
  ['<p className="hidden peer-hover/row:block" />', "peer-hover/row:block"],
  ['<p className="opacity-0 group-hover/card:opacity-100" />', "group-hover/card:opacity-100"],
  ["<p className=\"hover:after:content-['More']\" />", "hover:after:content-"],
])("refuses %s in a component", (text, found) => {
  expect(cssProblems([], [{ path: "a.tsx", text }])).toStrictEqual([
    expect.stringContaining(`a.tsx:1: ${found}`),
  ]);
});

it.each([
  ['<ul className="max-h-80 overflow-y-auto [scrollbar-gutter:stable]" />', "relative"],
  ['const LIST = "relative phone:overflow-auto";', "scrollbar-gutter"],
  [
    '<p className="forced-colors:bg-[Highlight] forced-colors:text-[HighlightText]" />',
    "forced-color-adjust-none",
  ],
])("asks %s for what belongs with it", (text, message) => {
  expect(cssProblems([], [{ path: "a.tsx", text }])).toStrictEqual([
    expect.stringContaining(message),
  ]);
});

it("tells of a reduced motion rule in another stylesheet that may lose", () => {
  const still = "@media (prefers-reduced-motion: reduce) { .row { animation: none } }";
  const sheets = [
    { path: "a.css", text: still },
    { path: "b.css", text: ".row { animation: slide 1s }" },
  ];

  expect(cssProblems(sheets, [])).toStrictEqual([expect.stringContaining("b.css:1")]);
});

it("accepts utilities that restyle what is already in view", () => {
  const text = `<p className="hidden group-hover:block data-[open]:block" /><p className="group-hover:underline opacity-60 hover:opacity-100 group-hover:hidden" /><p className="peer-hover:opacity-0" />`;

  expect(cssProblems([], [{ path: "a.tsx", text }])).toStrictEqual([]);
});

it("accepts the clip utilities and window units that follow the toolbars", () => {
  const text = `<p className="overflow-x-clip min-h-[40dvh] transition-opacity relative overflow-y-auto [scrollbar-gutter:stable] forced-color-adjust-none forced-colors:bg-[Highlight]" style={{ height: "4svh" }} />`;

  expect(cssProblems([], [{ path: "a.tsx", text }])).toStrictEqual([]);
});
