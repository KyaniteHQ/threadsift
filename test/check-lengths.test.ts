import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { describe, it } from "vitest";

import { faceFileProblems } from "../tools/check-font-faces-css.ts";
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
});
