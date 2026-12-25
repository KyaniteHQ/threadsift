import assert from "node:assert/strict";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "vitest";

import { MarkdownTree } from "../web/src/reader/MarkdownTree.tsx";

const drawn = (text: string) =>
  renderToStaticMarkup(
    createElement(MarkdownTree, { text, parts: {}, footnotes: {}, rehypePlugins: [] }),
  );

describe("the Reader draws the saved Markdown of a page it does not trust", () => {
  it("shows raw HTML as text", () => {
    assert.equal(
      drawn("a <img src=x onerror=alert(1)>\n\n<script>alert(1)</script>"),
      "<p>a &lt;img src=x onerror=alert(1)&gt;</p>\n&lt;script&gt;alert(1)&lt;/script&gt;",
    );
  });

  it("empties an address that is not a readable one", () => {
    assert.equal(
      drawn("[a](javascript:alert(1)) [c](https://e.test/)"),
      '<p><a href="">a</a> <a href="https://e.test/">c</a></p>',
    );
  });

  it("keeps the alignment of a column", () => {
    assert.equal(
      drawn("| a |\n| -: |\n| 1 |"),
      '<table><thead><tr><th style="text-align:right">a</th></tr></thead><tbody><tr><td style="text-align:right">1</td></tr></tbody></table>',
    );
  });

  it("joins a footnote to its text and back", () => {
    const html = drawn("a[^1]\n\n[^1]: note");

    assert.match(
      html,
      /<a href="#user-content-fn-1" id="user-content-fnref-1" data-footnote-ref="true" aria-describedby="footnote-label">1<\/a>/u,
    );
    assert.match(
      html,
      /<a href="#user-content-fnref-1" data-footnote-backref="" aria-label="Back to reference 1" class="data-footnote-backref">/u,
    );
  });
});
