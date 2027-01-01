import assert from "node:assert/strict";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "vitest";

import { MarkdownTree } from "../web/src/reader/MarkdownTree.tsx";
import type { MarkdownParts } from "../web/src/reader/MarkdownTree.tsx";
import { Link } from "../web/src/reader/ReaderLink.tsx";

const drawn = (text: string, parts: MarkdownParts = {}) =>
  renderToStaticMarkup(
    createElement(MarkdownTree, { text, parts, footnotes: {}, rehypePlugins: [] }),
  );

const linked = (shown: string) => drawn(`[${shown}](https://other.test/)`, { a: Link });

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
    assert.match(html, /<h2 [^>]*id="footnote-label"/u);
    assert.match(html, /<li id="user-content-fn-1">/u);
  });

  it("gives a part its checked address, its children and its node", () => {
    assert.equal(
      drawn("![b](data:x)![c](https://e.test/c.png)\n\n**d**", {
        img: ({ src, alt }) => `[${alt ?? ""}|${src ?? ""}]`,
        strong: ({ node, children }) => createElement("b", { title: node.tagName }, children),
      }),
      '<p>[b|][c|https://e.test/c.png]</p>\n<p><b title="strong">d</b></p>',
    );
  });

  it("starts a numbered list at its own number", () => {
    assert.equal(drawn("3. a"), '<ol start="3">\n<li>a</li>\n</ol>');
  });

  it("marks a link that shows a bare address, but not one that also shows raw HTML", () => {
    assert.match(linked("https://good.test"), /<a [^>]*data-address="true"/u);
    assert.doesNotMatch(linked("https://good.test <x>"), /data-address/u);
  });

  it("draws a text of 70,000 paragraphs", () => {
    assert.equal(drawn("a\n\n".repeat(70_000)).match(/<p>/gu)?.length, 70_000);
  });
});
