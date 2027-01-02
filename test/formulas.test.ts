import assert from "node:assert/strict";

import { parseHTML } from "linkedom";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, it } from "vitest";

import { rehypeFormulas } from "../src/core/contract/formulas.ts";
import { MarkdownTree } from "../web/src/reader/MarkdownTree.tsx";
import { keptGlobals } from "./kept-globals.ts";

function formulasOf(text: string): ReadonlyArray<string> {
  const found: Array<string> = [];

  renderToStaticMarkup(
    createElement(MarkdownTree, {
      text,
      parts: {
        formula: ({ "data-tex": tex = "", "data-block": block = false }) => {
          found.push(block ? `block ${tex}` : tex);

          return null;
        },
      },
      footnotes: {},
      rehypePlugins: [rehypeFormulas],
    }),
  );

  return found;
}

const NO_FORMULAS = [
  "$5 and $10",
  "It costs $5, $10 or $20, not $1,000.",
  "From $5 to 10$, or 5$ to 10$ for two.",
  "$5/$10/$20 and $5-$10 and $5–$10",
  "between $5 and 10$ a month",
  "$HOME and $PATH",
  '$HOME/$USER, $HOME:$PATH, "$HOME"/"$USER" and $HOME$',
  "echo $$ and then $$ again",
  "$('#a').on('click', $b) and $(this).find($c)",
  "$(document)/$(this), $.ajax/$.get and $.ajax($url)",
  "Places rated $$ or $$$, not $$$$",
  "$GME to the moon, $AMC/$BB",
  "echo $HOME/$? and $1:$? and $HOME/x$?",
  `echo "$1" "$@" and '$1' '$@'`,
  "echo $$ + $$",
  String.raw`An \$x\$ that is escaped`,
  "$ x $ and $x $ and $ x$",
  "$x\n\ny$",
  "`$x$` and `a $` b $x",
  "```sh\necho $x$\n```",
  "$a `$` b$",
  "$a [b](https://e.test/) c$",
  "$a&alpha;b^2$",
  "$a ![b](https://e.test/b.png) c^2$",
] as const;

const FORMULAS: ReadonlyArray<readonly [text: string, ...formulas: ReadonlyArray<string>]> = [
  ["Let $x$, $y$ and $E = mc^2$.", "x", "y", "E = mc^2"],
  ["It costs $5, and $x$ is free.", "x"],
  ['$5$ of them, ($n$), "$m$", $k$-th, $i$: $j$; **$b$**', "5", "n", "m", "k", "i", "j", "b"],
  [String.raw`$\$5$ is a price`, String.raw`\$5`],
  ["$$x$$ and\n\n$$\na \\\\\nb\n$$", "block x", "block a \\\\\nb"],
  [String.raw`$\{a\}$ and $a\,b$`, String.raw`\{a\}`, String.raw`a\,b`],
  ["$a*b*c$ and $x_{1}, x_{2}$", "a*b*c", "x_{1}, x_{2}"],
  [
    "$\\mathbf{x}_1, \\dots, \\mathbf{x}_T$ in *real steps* ${\\beta_t}_{t=1}^T$",
    String.raw`\mathbf{x}_1, \dots, \mathbf{x}_T`,
    String.raw`{\beta_t}_{t=1}^T`,
  ],
  [String.raw`$\[-1, 1\]$ and $a \* b$`, "[-1, 1]", "a * b"],
  ["$a &lt; b$ and $a < b$", "a < b", "a < b"],
  ["$`a_{1} * b_{2}`$", "a_{1} * b_{2}"],
  ["> $$\n> a\n> = b_1\n> $$", "block a\n= b_1"],
  ["- one $x\r\n  = y$\r\n- two", "x\r\n= y"],
  ["| a |\n|---|\n| $x_1$<br>$x_2$ |", "x_1", "x_2"],
  ["Is it $x$? And $f'$: $x_+$, $x,$ $+$.", "x", "f'", "x_+", "x,", "+"],
  ["其中$x$是 and $x$는", "x", "x"],
];

describe("the formulas of a post", () => {
  it("leaves prices, variables and code as text", () => {
    for (const text of NO_FORMULAS) assert.deepEqual(formulasOf(text), [], text);
  });

  it("takes the TeX as it was written", () => {
    for (const [text, ...formulas] of FORMULAS) assert.deepEqual(formulasOf(text), formulas, text);
  });
});

const drawing = async () => (await import("../web/src/reader/draw-formula.ts")).drawFormula;

describe("a formula that a stranger wrote", () => {
  const restore = keptGlobals(["document"]);

  beforeAll(() => {
    const { document } = parseHTML("<!doctype html><main></main>");

    Object.defineProperty(document, "compatMode", { value: "CSS1Compat" });
    Object.defineProperty(globalThis, "document", { configurable: true, value: document });
  });

  afterAll(restore);

  it("is drawn as MathML", async () => {
    const draw = await drawing();

    assert.equal(draw("x^2", false)?.textContent, "x2");
    assert.equal(draw(String.raw`\begin{aligned}a&=b\\c&=d\end{aligned}`, true)?.localName, "math");
    assert.ok(draw(String.raw`x \tag{1}`, true));
    assert.equal(draw("x", true)?.textContent, "x");
    assert.equal(draw(String.raw`\label{a}x`, true)?.querySelector("[id]"), null);
  });

  it("is drawn without the attributes that the policy of the page refuses", async () => {
    const draw = await drawing();
    const bold = draw(String.raw`\pmb{x}`, false);

    assert.ok(bold);
    assert.equal(bold.querySelector("[style]"), null);
    assert.ok(draw(String.raw`\sideset{_1}{^2}\sum`, true) === null);
  });

  it("stays text when nothing of it can be seen", async () => {
    const draw = await drawing();

    for (const tex of [
      String.raw`\,`,
      String.raw`\phantom{x}`,
      String.raw`\phantom{\rule{1em}{1em}}`,
    ]) {
      assert.ok(draw(tex, true) === null, tex);
    }

    assert.ok(draw(String.raw`\phantom{x}y`, true));
    assert.ok(draw(String.raw`\rule{1em}{1em}`, true));
  });

  it("stays text when it is wrong, reaches out or grows without end", async () => {
    const draw = await drawing();

    for (const tex of [
      "x_",
      String.raw`\unheardof`,
      String.raw`\frac{1}`,
      String.raw`\ref{a}`,
      String.raw`\href{https://e.test}{x}`,
      String.raw`\includegraphics{https://e.test/a.png}`,
      String.raw`\style{position:fixed}{x}`,
      String.raw`\def\a{\a\a}\a`,
      `\\def\\a{${"x^2".repeat(1500)}}${String.raw`\a`.repeat(900)}`,
      `\\newcommand{\\a}{x}\\a`,
      String.raw`\dots`.repeat(1500),
      "x".repeat(20_000),
      `${String.raw`\sqrt{`.repeat(300)}x${"}".repeat(300)}`,
      "{".repeat(9000),
    ]) {
      assert.ok(draw(tex, true) === null, tex.slice(0, 60));
    }
  });
});
