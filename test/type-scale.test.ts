import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { typeScaleProblems } from "../tools/type-scale.ts";
import type { KnownInversion } from "../tools/type-scale.ts";

const HEADINGS = `:root {
  --bp-phone: 480px; --bp-narrow: 760px;
  --t-read: max(1rem, 16px); --t-section: max(1.25rem, 16px); --t-meta: max(0.9rem, 12px);
}
.app { font-size: var(--t-meta) }
.md { font-size: var(--t-read) }
.rd-h { font-size: var(--t-section) }
.pg-title, .rd-title { font-size: calc(var(--t-section) + 0.5rem) }
.md .h-2 { font-size: min(1.1em, var(--t-section)) }
.md .h-3 { font-size: 1em }`;
const problemsWith = (css: string, known: ReadonlyArray<KnownInversion> = []) =>
  typeScaleProblems([{ path: "a.css", text: HEADINGS + css }], known);

const RIGHT = [
  ".x { font-size: max(0.8rem, 12px) }",
  ".x { font: inherit } .y { font: 600 max(12px, 1rem) / 1.4 serif }",
  ".x { --small: max(0.7rem, 12px); font-size: var(--small) }",
  ".x { font-size: clamp(12px, 4cqi, 2rem) }",
  '.app[data-bp~="phone"] .x { font-size: max(12px, 1rem) }',
  ".tp-overview h3 { font-size: min(1.125em, var(--t-section)) }",
  ".tp { .rd-h { font-size: 2.5rem } h3 { font-size: 2.2rem } }",
];

const SMALL = [
  ".x { font-size: 0.7rem }",
  ".x { @media (width < 500px) { font-size: 8px } }",
  "@container (width < 500px) { .x { font-size: 8px } }",
  ".x { font: 8px serif }",
  ".x { --small: 8px; font-size: var(--small) }",
  ".x { font-size: max(1rem, calc(22px - 1rem)) }",
  ".x small { font-size: 80% }",
  ".x { font-size: 3vw }",
  '.app:is([data-style="desk"], [data-style="field"]) .x { font-size: 0.7rem }',
  '.app:not([data-bp~="phone"]) .x { font-size: 0.7rem }',
];

const DISORDERED: ReadonlyArray<readonly [css: string, how: RegExp]> = [
  [
    '.app[data-size="large"] { --t-read: 1.5rem } .md .h-2 { font-size: 1.2em }',
    /\.md \.h-2 is [\d.]+px, larger/u,
  ],
  [".narrow .rd-title { font-size: clamp(16px, 2vw, 40px) }", /\.rd-title is 16\.0px, smaller/u],
  [".rd-title.big { font-size: 13px }", /\.rd-title\.big is 13\.0px, smaller/u],
  [
    '.app[data-bp~="narrow"] .pg-title { font-size: 1.1rem }',
    /\.pg-title is 17\.6px, smaller .* at 320px wide/u,
  ],
  [".md .h-2 { font-size: 19px } .rd-h { font-size: 18px }", /\.h-2 is 19\.0px, larger/u],
  [".pr-side h3 { font-size: 1.6rem }", /\.pr-side h3 is 25\.6px, larger/u],
  [
    ".lg-row { font-size: 1rem } .lg-row h4 { font-size: 1.4em }",
    /\.lg-row h4 is 22\.4px, larger/u,
  ],
];

describe("the type scale keeps its floors and the order of its headings", () => {
  it.each(RIGHT)("passes %s", (css) => {
    assert.deepEqual(problemsWith(css), []);
  });

  it.each(SMALL)("refuses the small text of %s", (css) => {
    assert.match(problemsWith(css).join("\n"), /\.x(?: small)? is [\d.]+px, under 12px/u);
  });

  it.each(DISORDERED)("refuses the order of %s", (css, how) => {
    assert.match(problemsWith(css).join("\n"), how);
  });

  it("names the one Look that shrinks a text", () => {
    const problems = problemsWith(
      `.app[data-style="ledger"] { --t-note: 0.7rem } :root { --t-note: 13px }
       .x { small { font-size: var(--t-note) } }`,
    );

    assert.equal(problems.length, 1);
    assert.match(
      problems[0] ?? "",
      /^a\.css: \.x small is 11\.2px, under 12px, with style ledger/u,
    );
  });

  it("refuses a size it cannot measure", () => {
    assert.match(problemsWith(".x { font-size: 1vh }").join(), /\.x has a size this check cannot/u);
  });

  it("allows a known inversion only while it exists and grows no further", () => {
    const css = '.app[data-size="large"] .rd-title { font-size: max(1.2rem, 16px) }';
    const known = { selector: '.app[data-size="large"] .rd-title', look: { "data-size": "large" } };

    assert.deepEqual(problemsWith(css, [{ ...known, by: 0.8 }]), []);
    assert.match(problemsWith(css, [{ ...known, by: 0.5 }]).join(), /smaller/u);
    assert.match(problemsWith("", [{ ...known, by: 0.8 }]).join(), /keeps its place now/u);
  });

  it("fails when a band has no width", () => {
    const css = HEADINGS.replace("--bp-phone: 480px; ", "");
    const phone = '.app[data-bp~="phone"] .x { font-size: 12px }';

    assert.deepEqual(typeScaleProblems([{ path: "a.css", text: css + phone }]), [
      "no token --bp-phone says how wide the band phone is",
    ]);
  });

  it("fails when a heading it compares no longer exists", () => {
    const problems = typeScaleProblems([
      { path: "a.css", text: HEADINGS.replace(".pg-title, ", "") },
    ]);

    assert.deepEqual(problems, [
      "no rule gives .pg-title a size: update the names in tools/type-scale.ts",
    ]);
  });
});
