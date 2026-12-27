import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { typeScaleProblems } from "../tools/type-scale.ts";

const HEADINGS = `:root { --t-read: max(1rem, 16px); --t-section: max(1.25rem, 16px); }
.rd-h { font-size: var(--t-section) }
.pg-title { font-size: calc(var(--t-section) + 0.5rem) }
.md .h { font-size: min(1.1em, var(--t-section)); }`;
const problemsWith = (css: string) => typeScaleProblems([{ path: "a.css", text: HEADINGS + css }]);

describe("the type scale keeps its floors and the order of its headings", () => {
  it("passes a scale that holds at every browser font", () => {
    assert.deepEqual(problemsWith(".x { font-size: max(0.8rem, 12px) }"), []);
  });

  it("refuses a text that shrinks with the browser font, in the one Look that shrinks it", () => {
    const problems = problemsWith(
      `.app[data-style="ledger"] { --t-note: 0.7rem } :root { --t-note: 13px }
       .x { small { font-size: var(--t-note) } }`,
    );

    assert.equal(problems.length, 1);
    assert.match(problems[0] ?? "", /^a\.css: \.x small is 6\.3px, under 12px, with style ledger/u);
  });

  it("refuses a heading that leaves its place in the order", () => {
    assert.match(
      problemsWith(
        '.app[data-size="large"] { --t-read: 1.5rem; } .md .h { font-size: 1.2em }',
      ).join(),
      /\.md \.h is [\d.]+px, larger than the section heading/u,
    );
    assert.match(
      problemsWith(".narrow .rd-title { font-size: clamp(16px, 2vw, 40px) }").join(),
      /\.rd-title is 16\.0px, smaller than the section heading/u,
    );
  });

  it("fails when a heading it compares no longer exists", () => {
    assert.match(typeScaleProblems([{ path: "a.css", text: "" }]).join(), /update ROLES/u);
  });
});
