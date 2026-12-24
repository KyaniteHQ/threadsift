import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { smartFaceProblems } from "../tools/check-smart-faces.ts";

const read = (path: string) =>
  readFileSync(new URL(`../design/system/${path}`, import.meta.url), "utf8");

const SOUND = {
  tokens: read("tokens.css"),
  sheet: read("smart-faces.css"),
  hasFile: () => true,
};

const HEX = 'url("./fonts/GeistHex.woff2") format("woff2")';
const NEEDS_HEX = `smart-faces.css: "Geist Hex" needs one @font-face with src: ${HEX}`;

const hasAllButMarkdown = (path: string) => path !== "./fonts/GeistMarkdown.woff2";

const changed = (text: string, from: string, to: string) => {
  assert.ok(text.includes(from));

  return text.replace(from, () => to);
};

describe("the font face check rejects a smart face that would draw no effect", () => {
  it("passes the stacks and faces of the design system", () => {
    assert.deepEqual(smartFaceProblems(SOUND), []);
  });

  it("rejects a face with no source, with a source it cannot read and with the file of another face", () => {
    for (const [from, to] of [
      [`src: ${HEX}; `, ""],
      [HEX, "url(./fonts/absent.woff2)"],
      ["GeistHex.woff2", "GeistHexShortcuts.woff2"],
    ] as const) {
      const sheet = changed(SOUND.sheet, from, to);

      assert.deepEqual(smartFaceProblems({ ...SOUND, sheet }), [NEEDS_HEX]);
    }
  });

  it("rejects a stack that starts with the face of another stack", () => {
    const tokens = changed(
      SOUND.tokens,
      '--f-code: "Geist Hex"',
      '--f-code: "Geist Hex Shortcuts"',
    );

    assert.deepEqual(smartFaceProblems({ ...SOUND, tokens }), [
      'tokens.css: --f-code starts with "Geist Hex Shortcuts", not with "Geist Hex"',
    ]);
  });

  it("rejects a font file that does not exist", () => {
    assert.deepEqual(smartFaceProblems({ ...SOUND, hasFile: hasAllButMarkdown }), [
      "smart-faces.css: ./fonts/GeistMarkdown.woff2 does not exist",
    ]);
  });
});
