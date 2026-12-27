import { describe, expect, it } from "vitest";

import { focusProblems } from "../tools/focus-rules.ts";

const problemsOf = (css: string, markup = "") =>
  focusProblems([{ path: "a.css", text: css }], [{ path: "A.tsx", text: markup }]);

describe("the focus rules of the stylesheets", () => {
  it.each([
    ["a transparent outline", ".field:focus-visible { outline-color: transparent; }"],
    ["the pointer alone", ".btn:focus:not(:focus-visible) { outline: none; }"],
    ["no forced colours", "@media (forced-colors: none) { .field { outline: none; } }"],
    ["a decoration with an alternative", '.tag::before { content: "#" / ""; }'],
    [
      "a mark on the box around the field",
      ".box input { outline: none; } .box:has(input:focus-visible) { outline: 2px solid; }",
    ],
  ])("pass %s", (_what, css) => {
    expect(problemsOf(css)).toEqual([]);
  });

  it("let a page heading take the focus without a ring", () => {
    expect(problemsOf(".pg-h { outline: none; }", '<h1 className="pg-h" tabIndex={-1}>')).toEqual(
      [],
    );
  });

  it.each([
    ["an outline that nothing replaces", ".menu { a { outline: 0; } }", "drops the focus outline"],
    [
      "an outline for a chosen tab",
      ".tab[aria-selected='true'] { outline: 2px solid; }",
      "a state that is not focus",
    ],
    ["a spoken arrow", '.more::after { content: "→"; }', "a screen reader speaks"],
  ])("refuse %s", (_what, css, problem) => {
    expect(problemsOf(css)).toEqual([expect.stringContaining(problem)]);
  });
});
