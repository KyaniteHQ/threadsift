import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { describe, it } from "vitest";

import { capProblems, faceFileProblems } from "../tools/check-font-faces-css.ts";
import { fontMetricsOf } from "../tools/font-metrics.ts";
import { lengthProblems } from "../tools/length-rules.ts";

const sheet = (text: string, path = "a.css") => ({ path, text });
const component = (text: string) => ({ path: "A.tsx", text });

describe("the length check refuses a distance, text size or corner that no token holds", () => {
  it("refuses each unit, letter case, shorthand and fallback", () => {
    for (const declaration of [
      "margin: 13px",
      "PADDING: 13PX",
      "gap: 2vw",
      "gap: 2cqi",
      "top: calc(100% - 12px)",
      "font-size: 12pt",
      "font: 13px/1.4 serif",
      "border-radius: 1px",
      "margin: var(--s1, 13px)",
      "margin: 13px !important",
    ]) {
      assert.equal(lengthProblems([sheet(`.x { ${declaration} }`)], []).length, 1, declaration);
    }
  });

  it("follows a local variable to its definition, unless the variable names a box", () => {
    const spaced = ".x { --room: 17px; --far: var(--room); margin: var(--far) }";

    assert.deepEqual(lengthProblems([sheet(spaced)], []), [
      "a.css:1: --room: 17px is a literal spacing",
    ]);
    assert.deepEqual(lengthProblems([sheet(`${spaced} .y { width: var(--room) }`)], []), []);
  });

  it("refuses a size that two stylesheets repeat, however each writes it", () => {
    for (const [one, other] of [
      ["width: 127px", "width: 127.0px"],
      ["flex: 0 0 131px", "flex-basis: 131px"],
      ["height: 48px", "block-size: 3rem"],
    ] as const) {
      const sheets = [sheet(`.x { ${one} }`), sheet(`.y { ${other} }`, "b.css")];

      assert.equal(lengthProblems(sheets, []).length, 2, one);
    }
  });

  it("refuses an arbitrary utility and an inline style", () => {
    for (const markup of [
      '<p className="space-y-[13px]" />',
      '<p className="md:-mt-[13px]" />',
      '<p className="rounded-[7px]" />',
      '<p className="[padding:13px]" />',
      '<p style={{ padding: "19px" }} />',
      "<p style={{ marginTop: 19 }} />",
    ]) {
      assert.equal(lengthProblems([], [component(markup)]).length, 1, markup);
    }
  });

  it("accepts steps, text units, hairlines, tracks and the box size of one layout", () => {
    const styles = `.x {
      margin: calc(var(--s4) * -1) 0.5em;
      inset: 1px;
      padding-block: 14vh 0;
      grid-template-columns: 186px 1fr;
      width: 72px;
    }`;
    const markup = '<p className="w-[17px] underline-offset-[0.28em]" style={{ opacity: 1 }} />';

    assert.deepEqual(lengthProblems([sheet(styles)], [component(markup)]), []);
  });
});

const face = (overrides: string) =>
  `@font-face { font-family: Low; src: url(./low.woff2); ${overrides} }`;

describe("the font face check follows a face of our own to its files", () => {
  it("refuses a file that the package does not have", () => {
    const cutive = readFileSync(
      new URL("../design/system/faces/cutive.css", import.meta.url),
      "utf8",
    );

    assert.deepEqual(
      faceFileProblems("cutive.css", cutive, () => true),
      [],
    );
    assert.deepEqual(
      faceFileProblems(
        "cutive.css",
        cutive,
        (path) => !path.endsWith("cutive-latin-400-normal.woff2"),
      ),
      ["cutive.css: @fontsource/cutive/files/cutive-latin-400-normal.woff2 does not exist"],
    );
  });

  it("refuses a face whose capitals sit off the middle of the line", () => {
    const metrics = fontMetricsOf(
      readFileSync(
        new URL(
          "../node_modules/@fontsource/cutive/files/cutive-latin-400-normal.woff2",
          import.meta.url,
        ),
      ),
    );

    assert.match(
      capProblems(
        "Face low",
        face("ascent-override: 60%; descent-override: 70%"),
        () => metrics,
      )[0] ?? "",
      /^Face low: its capitals sit 0\.\d+em above the middle/u,
    );
    assert.match(
      capProblems(
        "Face low",
        face("ascent-override: 130%; descent-override: 10%"),
        () => metrics,
      )[0] ?? "",
      /below the middle/u,
    );
  });
});
