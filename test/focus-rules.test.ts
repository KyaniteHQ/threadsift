import { describe, expect, it } from "vitest";

import { focusProblems, sourcesUnder } from "../tools/focus-rules.ts";

const problemsOf = (css: string, markup = "") =>
  focusProblems([{ path: "a.css", text: css }], [{ path: "A.tsx", text: markup }]);

const pick = (word: string) => `const PICK = "rounded-r2 focus-visible:${word}";`;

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
    [
      "a mark on the wrapper while the focus is within it",
      ".box > input:focus-visible { outline: none; } @media (forced-colors: active) { .box:focus-within { outline: 2px solid; } }",
    ],
    [
      "a mark on the same control",
      ".ok { outline: none; } .ok:focus-visible { outline: 2px solid; }",
    ],
    ["an active row with a border", ".row[data-active] { border: 4px solid Highlight; }"],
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
    ["a width of zero", ".menu { outline: 0px; }", "drops the focus outline"],
    ["an important none", ".menu { outline: none !important; }", "drops the focus outline"],
    [
      "a replacement that forced colours leave out",
      ".menu { outline: none; } @media (forced-colors: none) { .box:has(.menu:focus-visible) { outline: 2px solid; } }",
      "drops the focus outline",
    ],
    [
      "an outline for an active row",
      "@media (forced-colors: active) { .row[data-active] { outline: 2px solid; } }",
      "a state that is not focus",
    ],
    [
      "an alternative that only print has",
      '.x::after { content: "!"; } @media print { .x::after { content: "!" / ""; } }',
      "a screen reader speaks",
    ],
    ["a spoken arrow", '.more::after { content: "→"; }', "a screen reader speaks"],
  ])("refuse %s", (_what, css, problem) => {
    expect(problemsOf(css)).toEqual([expect.stringContaining(problem)]);
  });

  it("refuse a folder without a stylesheet", () => {
    const root = new URL("../", import.meta.url);

    expect(() => sourcesUnder(root, "src/**/*.css")).toThrow("No file matches src/**/*.css");
  });

  it("refuse a heading class that a button has too", () => {
    const markup = '<h1 className="pg-h" tabIndex={-1}><button className="pg-h">';

    expect(problemsOf(".pg-h { outline: none; }", markup)).toEqual([
      expect.stringContaining("drops the focus outline"),
    ]);
  });

  it("refuse a utility class that drops the outline", () => {
    expect(problemsOf("", pick("outline-none"))).toEqual([
      expect.stringContaining("Use outline-hidden"),
    ]);
    expect(problemsOf("", pick("outline-hidden"))).toEqual([]);
  });
});
