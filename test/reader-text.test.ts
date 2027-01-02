import assert from "node:assert/strict";

import { parseHTML } from "linkedom";
import type { ContextType } from "react";
import { afterAll, beforeAll, describe, it, onTestFinished, vi } from "vitest";

import { codePointCount } from "../src/core/contract/code-points.ts";
import type { CommentNode } from "../src/core/contract/comment-view.ts";
import { postMarkdown } from "../src/core/contract/pasted-text-contract.ts";
import { projectTree, projectText } from "../src/core/contract/text-projection.ts";
import { DatabaseContext } from "../web/src/data/database-context.ts";
import { DrawRequestSchema } from "../web/src/reader/diagram-messages.ts";
import { copiedText, holdsDrawn, projectDom } from "../web/src/reader/dom-projection.ts";
import { markIds } from "../web/src/reader/highlight-ids.ts";
import type { MarkSpan } from "../web/src/reader/highlight-marks.ts";
import { POST_KEY } from "../web/src/reader/highlight-target.ts";
import { HighlightsContext } from "../web/src/reader/highlights-context.ts";
import { ArrivalContext } from "../web/src/reader/place-arrival.ts";
import { postHeadingsIn } from "../web/src/reader/post-headings.ts";
import { PostText } from "../web/src/reader/PostText.tsx";
import { rehypeRaisedText } from "../web/src/reader/raised-text.ts";
import { useCommentPages } from "../web/src/reader/use-comment-pages.ts";
import { useStartFirst } from "../web/src/reader/use-start-first.ts";
import { quoteLines } from "../web/src/reader/x-quote-lines.ts";
import { XAttributionScope } from "../web/src/reader/XPostByline.tsx";
import { heldTimers } from "./held-timers.ts";
import { keptGlobals } from "./kept-globals.ts";
import { DATABASE, drawn, lastDrawn, openOn, reactPage } from "./react-page.ts";
import { until } from "./until.ts";

const { createElement } = await import("react");

const HIGHLIGHTS = {
  quoteLanguage: () => "",
  exactQuote: (_commentId: string | null, shown: string) => shown,
  items: [],
  spans: new Map(),
  failure: null,
  reveal: null,
  keep: () => Promise.resolve(),
  remove: () => Promise.resolve("removed" as const),
  open: () => {},
  dismiss: () => {},
  show: () => {},
};

const node = (id: string, parentId: string | null, depth: number): CommentNode => ({
  kind: "comment",
  id,
  parentId,
  depth,
  author: "ada",
  body: "Words.",
  postedAt: null,
  byAuthor: false,
});
function isRange(value: object): value is Range {
  return "intersectsNode" in value;
}

describe("the text of the Reader", () => {
  const page = reactPage();

  it("counts every reply under a folded comment, also those below its replies", async () => {
    const nodes = [node("a", null, 0), node("b", "a", 1), node("c", "b", 2), node("d", "a", 1)];
    const draws = vi.fn<(counts: ReadonlyMap<string, number>) => void>();

    function Probe() {
      draws(useCommentPages(nodes).counts);

      return null;
    }

    const { close } = await openOn(
      page,
      createElement(
        DatabaseContext,
        { value: DATABASE },
        createElement(HighlightsContext, { value: HIGHLIGHTS }, createElement(Probe)),
      ),
    );
    onTestFinished(close);

    const counts = lastDrawn(draws);

    assert.deepEqual([counts.get("a"), counts.get("b"), counts.get("d")], [3, 1, undefined]);
  });

  it("draws the start of a very long text first, and then all of it", async () => {
    const paragraphs = "Words of a very long page.\n\n".repeat(5000);
    const referring = `${paragraphs}> [one]: https://example.com/one\n`;
    vi.stubGlobal("requestAnimationFrame", (draw: () => void) => setTimeout(draw, 0));
    vi.stubGlobal("cancelAnimationFrame", clearTimeout);

    for (const [text, waits, startsShort] of [
      [paragraphs, false, true],
      [paragraphs, true, false],
      [referring, false, false],
    ] as const) {
      const draws = vi.fn<(shown: string) => void>();
      const arrival = { place: null, waiting: () => waits, end: () => {} };

      const Probe = () => {
        draws(useStartFirst(text).shown);

        return null;
      };

      const { close } = await openOn(
        page,
        createElement(ArrivalContext, { value: arrival }, createElement(Probe)),
      );
      const [first = ""] = draws.mock.calls[0] ?? [];

      assert.ok(text.startsWith(first));
      assert.equal(first.length < text.length, startsShort);
      await until(() => lastDrawn(draws) === text, "the whole text");
      await close();
    }
  });

  it("places a selection in whole characters, also after an emoji", (t) => {
    const { window, document } = parseHTML("<!doctype html><p>🦊🦊 red fox</p>");

    t.onTestFinished(keptGlobals(["Text", "HTMLElement"]));
    Object.defineProperty(globalThis, "Text", { configurable: true, value: window.Text });
    Object.defineProperty(globalThis, "HTMLElement", {
      configurable: true,
      value: window.HTMLElement,
    });

    const root = document.querySelector("p");
    const words = root?.firstChild;

    assert.ok(root && words);

    const from = "🦊🦊 ".length;
    const range = {
      intersectsNode: () => true,
      startContainer: words,
      startOffset: from,
      endContainer: words,
      endOffset: from + "red".length,
    };

    assert.ok(isRange(range));

    assert.deepEqual(projectDom(root).spanOf(range), { start: 3, end: 6 });
  });
});

const ITEM_ID = 7;
const STORED = `/api/files/items/${String(ITEM_ID)}/img-1-0-0.png`;
const IMAGES = [{ url: STORED, width: 40, height: 30, sourceUrl: "https://example.com/fox.png" }];
const PASTED = postMarkdown(
  "reddit",
  "# x\n[1]: https://example.org/source\n\n  ~~x~~ List<String>  two`````spaces\n",
);
const POSTS = [
  "One[^1] and two[^footnote-label].\n\n[^1]: First.\n\n[^footnote-label]: Second.",
  "## footnote-label\n\nText with a <b>tag</b> and `code`.",
  `Before ![](${STORED}) after.\n\n![A fox](${STORED})\n\n![](https://example.com/far.png)`,
  "- [x] done\n- [ ] open\n\n1. one\n2. two\n\n> Quoted 🦊 text",
  "```ts\nconst a = 1;\nconst b = 2;\n```\n\n    indented\n\n---\n\n### Third ~~old~~ *new* **bold**",
  PASTED,
  "| a | b |\n|---|---|\n| 1 | [two](https://example.com) |\n\nLine  \nbreak https://example.com/x",
];

const LETTERS = /\s/gu;

const lettersOf = (text: string): string => text.replaceAll(LETTERS, "");

const wordsAt = (text: string, start: number, end: number): string =>
  Array.from(text).slice(start, end).join("");

const STEP = 5;
const LENGTHS = [1, 7, 60];

function spansOver(text: string): ReadonlyArray<MarkSpan> {
  const size = codePointCount(text);

  return Array.from({ length: Math.ceil(size / STEP) }, (_, at) => {
    const start = at * STEP;
    const length = Math.min(LENGTHS[at % LENGTHS.length] ?? 1, size - start);

    return { id: at + 1, start, length };
  }).filter(({ start, length }) => wordsAt(text, start, start + length).trim() !== "");
}

const isAdded = ({ parentElement }: Readonly<Node>): boolean =>
  parentElement?.closest("button, [data-projection-ignore]") !== null;

function textsOf(part: Readonly<Element>): ReadonlyArray<Text> {
  return Array.from(part.childNodes).flatMap((child) => {
    if (child instanceof Text) return isAdded(child) ? [] : [child];

    return child instanceof HTMLElement ? textsOf(child) : [];
  });
}

function markedText(body: Readonly<Element>, id: number): string {
  return Array.from(body.querySelectorAll<HTMLElement>("mark[data-highlights]"))
    .filter((mark) => markIds(mark).includes(id))
    .flatMap((mark) => textsOf(mark))
    .map(({ data }) => data)
    .join("");
}

function afterHalf({ data }: Readonly<Text>): number {
  const half = Array.from(data);

  return half.slice(0, Math.floor(half.length / 2)).join("").length;
}

const CHART = "flowchart LR\n  a[One 🦊 <b>x</b>] -->|two| b(Three)\n\n  b --> c";
const DIAGRAM_POST = `Before.\n\n\`\`\`mermaid\n${CHART}\n\`\`\`\n\nAfter.`;

const CODE = [
  DIAGRAM_POST,
  '```ts\nimport { a } from "b";\n\n// A 🦊 comment\nexport const sum = (x: number): string => `${x} 🦊🦊`;\n```',
  '```python title="a.py"\ndef f(x: str) -> int:\n    """Two\n    lines"""\n    return len(x)  # é\n```',
  '- In a list:\n\n  ```json\n  { "a": [1, true, "🦊"] }\n  ```',
  "```diff\n@@ -1 +1 @@\n-const a = 1;\n+const a = 2;\n\n same\n```",
  "```html\n<p class='x'>A <b>tag</b> &amp; &lt;</p>\n\n```",
  "```unheard-of\nplain words\n```\n\n```\nno language\n```",
];

const CLASS_PART_BOXES =
  "> [!-warning] \\-warning\n> One.\n\n> [!type-flag] Type-flag\n> Two.\n\n> [!-tip] An own title\n> Three.";

const BOXES = [
  ...["NOTE", "TIP", "IMPORTANT", "WARNING", "CAUTION"].map(
    (kind) =>
      `> [!${kind}]\n> The *first* line.\n> The second.\n>\n> \`\`\`sh\n> echo "$HOME"\n> \`\`\``,
  ),
  ...["Note", "Tip", "Important", "Warning", "Caution"].map(
    (name) => `> [!${name.toLowerCase()}] ${name}\n> The saved form of an article.`,
  ),
  "> [!warning]- Before **you** start\n> Read this.",
  "> [!NOTE]\r\n> Windows\r\n> lines.\r\n\r\n> [!tip] Own title\r\n> Words.",
  "> [!TIP]  \n> After a hard break.\n\n> [!CAUTION]\n>\n> In a part of its own.",
  "> [!IMPORTANT]\n\n> Note that this is a quote.\n\n> [!quote] Of a kind with no name",
  "> Outer\n>\n> > [!NOTE]\n> > Inner 🦊 words",
  CLASS_PART_BOXES,
];

const LINKED = [
  "- [x] done `code`\n- [ ] open\n  - [X] inner",
  "See [the second](#set-up-1), [größe](#gr%C3%B6%C3%9Fe) and [nothing](#gone).\n\n## Set up\n\nOne.\n\n## Set up\n\nTwo.\n\n### Größe\n\nThree.",
];

const FORMULAS: ReadonlyArray<readonly [text: string, drawn: number]> = [
  [
    "Let $x$ be $E = mc^2$ 🦊 and $\\{a, b\\}$.\n\n$$\n\\sum_{i=1}^{n} x_i \\\\\n$$\n\nAfter $y$",
    5,
  ],
  ["So $\\mathbf{x}_1, \\mathbf{x}_T$ in *real* steps ${\\beta_t}_{t=1}^T$ with $`a_1`$ end.", 3],
  [
    "> A quote $a\n> = b$ and **bold $c$**\n\n| $x_1$ | b |\n|---|---|\n| [$z$](https://e.test/) | $$k$$ |",
    5,
  ],
  [
    "## The $\\alpha$ case\n\n- one $n$\n- two\n\n```math\n\\frac{a}{b}\n\nx_1\n```\n\nIt costs $5 or $10.",
    3,
  ],
  ["> [!NOTE]\n> The $r$ falls.\n\n> [!tip] A $q$ title\n> Words $\\unheardof$ and $v$", 3],
];

const RAISED: ReadonlyArray<readonly [text: string, drawn: string]> = [
  ["About 10<sup>36</sup> and H<SUB class='x'>2</sub >O", "About 10^{36} and H_{2}O"],
  ["2<sup>(1/2)</sup>, x<sup>1 < 2 and 4 > 3</sup>", "2^{(1/2)}, x^{1 < 2 and 4 > 3}"],
  ["x<sup>a<sup>*b* 🦊</sup></sup> and [y<sup>2</sup>](https://e.test)", "x^{a^{b 🦊}} and y^{2}"],
  [
    "An a</sub> b<sub>1<sup>2</sub>3</sup> and <sup>open",
    "An a</sub> b_{1<sup>2}3</sup> and <sup>open",
  ],
  [
    "A<sup>*b</sup>* and `<sup>c</sup>` $x<sup>2</sup>$",
    "A<sup>b</sup> and <sup>c</sup> $x<sup>2</sup>$",
  ],
  [
    "## Area in m<sup>2</sup>\n\n<sup>one<br>two</sup><b>x</b>",
    "Area in m^{2}^{one<br>two}<b>x</b>",
  ],
  [
    "| a | b |\n|---|---|\n| INT<br>INTEGER | x<BR/>y<sup>**n**<br>m</sup> |\n\nOne<br>two",
    "abINT|INTEGERx|y^{n|m}One<br>two",
  ],
  [
    "> [!tip] H<sub>2</sub>O first\n> Then x<sup>2\n> and</sup> more",
    "H_{2}O firstThen x^{2and} more",
  ],
  ["<p>10<sup>3</sup></p>\n\n<!-- a <sup>b</sup> -->", "<p>10^{3}</p><!-- a <sup>b</sup> -->"],
  [
    "See <svg viewBox='0 0 1 1'><title>A map 🦊</title><desc>Two *roads*</desc><text>No</text></svg>.",
    "See  A map 🦊: Two roads.",
  ],
  [
    '<svg role="img">\n<g><title>Part</title></g>\n</svg>\n\n<svg aria-label="map"/>',
    "DrawingDrawing",
  ],
  [
    "Wrap the icon in <svg> tags, *add* paths, and end with </svg> always.",
    "Wrap the icon in <svg> tags, add paths, and end with </svg> always.",
  ],
  [
    "5<sup><svg><path d='M0 0'/></svg></sup> <svg><title>Not closed</title>",
    "5^{Drawing} <svg><title>Not closed</title>",
  ],
];

const DRAWN_BESIDE = [
  ...CODE,
  ...BOXES,
  ...LINKED,
  ...FORMULAS.map(([text]) => text),
  ...RAISED.map(([text]) => text),
];

const rawTags = (...names: ReadonlyArray<string>) =>
  names.map((name) => ({ type: "raw", value: `<${name}>` }));

const ARRIVED = { place: null, waiting: () => false, end: () => {} };

const FOLDED = {
  color: "rgb(10, 20, 30)",
  lineHeight: "20px",
  paddingTop: "0px",
  paddingBottom: "0px",
  getPropertyValue: () => "1",
};

class BrowserPart {
  addEventListener(): void {}
  observe(): void {}
  disconnect(): void {}
  get(): string {
    return "ltr";
  }
}

type Seen = (entries: ReadonlyArray<Readonly<{ isIntersecting: boolean }>>) => void;

function NearScreen(seen: Seen) {
  return {
    observe: () => {
      seen([{ isIntersecting: true }]);
    },
    disconnect: () => {},
  };
}

const FRAME = { postMessage: vi.fn<(request: unknown, to: string) => void>() };

const ANSWER = { source: FRAME, origin: "null", data: { kind: "drawn", width: 300, height: 90 } };

function say(
  message: Readonly<{ source: object | null; origin: string; data: object }>,
): Promise<void> {
  window.dispatchEvent(Object.assign(new window.Event("message"), message));

  return drawn();
}

describe("the text a Highlight is anchored in", () => {
  const page = reactPage();
  const restore = keptGlobals([
    "Text",
    "HTMLElement",
    "ResizeObserver",
    "FormData",
    "getComputedStyle",
    "IntersectionObserver",
    "MutationObserver",
    "matchMedia",
  ]);

  beforeAll(() => {
    const { Text, HTMLElement } = parseHTML("").window;
    const present = {
      Text,
      HTMLElement,
      ResizeObserver: BrowserPart,
      FormData: BrowserPart,
      getComputedStyle: () => FOLDED,
      IntersectionObserver: NearScreen,
      MutationObserver: BrowserPart,
      matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
    };

    for (const [name, value] of Object.entries(present)) {
      Object.defineProperty(globalThis, name, { configurable: true, value });
    }

    Object.defineProperty(document, "compatMode", { value: "CSS1Compat" });
    Object.defineProperty(document, "fonts", {
      value: Object.assign(new EventTarget(), { ready: Promise.resolve() }),
    });
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
      configurable: true,
      value: 500,
    });
    Object.defineProperty(HTMLElement.prototype, "contentWindow", {
      configurable: true,
      value: FRAME,
    });
  });

  afterAll(() => {
    Reflect.deleteProperty(HTMLElement.prototype, "contentWindow");
    restore();
  });

  const openPost = (
    text: string,
    spans: ReadonlyArray<MarkSpan> = [],
    attribution: ContextType<typeof XAttributionScope> = null,
  ) =>
    openOn(
      page,
      createElement(
        ArrivalContext,
        { value: ARRIVED },
        createElement(
          HighlightsContext,
          { value: HIGHLIGHTS },
          createElement(
            XAttributionScope,
            { value: attribution },
            createElement(PostText, {
              text,
              targetKey: POST_KEY,
              language: "tr",
              spans,
              itemId: ITEM_ID,
              images: IMAGES,
              pasted: text === PASTED,
            }),
          ),
        ),
      ),
    );

  const wholePage = () => {
    const range = { intersectsNode: () => true, startContainer: page, endContainer: page };

    assert.ok(isRange(range));

    return range;
  };

  const body = () => page.querySelector(".md") ?? page;

  const colored = async () => {
    const { close } = await openPost("```ts\nconst a = 1;\n```\n\n$x^2$");

    await vi.waitFor(() => {
      assert.ok(page.querySelector(".code-keyword"));
      assert.equal(page.querySelectorAll("math").length, 1);
    });
    await close();
  };

  it("is one text on the screen and on the server, with pictures loaded and failed", async () => {
    await colored();

    for (const text of [...POSTS, ...DRAWN_BESIDE]) {
      const { close } = await openPost(text);
      const shown = () => projectDom(body()).text;
      const pictures = page.querySelectorAll("img");

      assert.equal(pictures.length, text.split(STORED).length - 1);
      assert.equal(shown(), projectText(text));
      assert.equal(page.querySelector(".md")?.getAttribute("lang"), "tr");

      for (const picture of pictures) picture.dispatchEvent(new window.Event("error"));

      await drawn();
      assert.equal(page.querySelector("img"), null);
      assert.equal(shown(), projectText(text));
      await close();
    }
  });

  it("names a box and finds a heading in a README with Windows line endings", async () => {
    const { close } = await openPost(
      "> [!NOTE]\r\n> Words.\r\n\r\nSee [it](#using-div).\r\n\r\n## Using `<div>`\r\n",
    );
    const link = page.querySelector(".il-a");

    assert.equal(page.querySelector(".callout-kind")?.textContent, "Note");
    assert.equal(page.querySelector(".callout-title"), null);
    assert.equal(link?.getAttribute("href"), "#using-div");
    await close();
  });

  it("draws raised and lowered words, a break in a cell and the words of a drawing, and keeps every other tag", async () => {
    await colored();

    const shown = (part: Readonly<Node>): string => {
      if (part instanceof Text) return part.data;

      const ignored = !(part instanceof HTMLElement) || part.matches("[hidden], .formula-drawn");
      const words = ignored ? "" : Array.from(part.childNodes, (child) => shown(child)).join("");

      if (ignored) return words;
      if (part.localName === "br") return "|";
      if (part.localName === "sup") return `^{${words}}`;

      return part.localName === "sub" ? `_{${words}}` : words;
    };

    for (const [text, expected] of RAISED) {
      const { close } = await openPost(text);

      assert.equal(shown(body()).replaceAll("\n", ""), expected);
      await close();
    }
  });

  it("copies raised words, a break in a cell, a drawing and a formula as the words that it shows", async () => {
    const { close } = await openPost(
      "10<sup>36</sup> and 2<sup>(1/2)</sup>[^1]\n\n| a | b |\n|---|---|\n| INT<br>INTEGER | `<br>` |\n\n<svg><title>A map</title><desc>Two roads</desc><path/></svg> and <svg/>\n\nLet $\\{a\\}$ and $\\{\\unheardof\\}$ be.\n\n[^1]: Note.",
    );
    const range = wholePage();

    assert.equal(
      copiedText(body(), range),
      "10³⁶ and 2^(1/2)\na\tb\nINT\nINTEGER\t<br>\nA map: Two roads and Drawing\nLet $\\{a\\}$ and $\\{\\unheardof\\}$ be.\nNote.",
    );
    await close();
  });

  it("copies the words that it shows, and not the quote, when a formula is all that is drawn", async () => {
    const { close } = await openPost(String.raw`Let $\{a\}$ be.`);

    assert.equal(holdsDrawn(body(), wholePage()), true);
    await close();
  });

  it("copies the line above a quoted post on X", async () => {
    const text = "Own words.\n\n> [@someone](https://x.com/someone/status/10)\n>\n> Quoted words.";
    const quoted = { id: "10", author: "someone", postedAt: null, start: text.indexOf(">") };
    const { close } = await openPost(text, [], {
      itemId: ITEM_ID,
      profiles: {},
      quotes: quoteLines(text, [quoted]),
    });
    const stored = projectText(text);

    assert.ok(page.querySelector(".x-byline"));
    assert.equal(stored, "Own words.\n@someone\nQuoted words.");
    assert.equal(copiedText(body(), wholePage()), stored);
    await close();
  });

  it("draws a drawing with a title of any length", () => {
    const title = Array.from({ length: 150_000 }, () => ({ type: "text", value: "a" }));
    const children = [...rawTags("svg", "title"), ...title, ...rawTags("/title", "/svg")];
    const tree = { type: "root", children };

    assert.equal(
      projectTree(rehypeRaisedText()(tree, { value: "<svg>" })).text,
      projectTree(tree).text,
    );
  });

  it("keeps the meaning of raised words in the contents", async () => {
    const { close } = await openPost(
      "## 10<sup>36</sup> m<sup>2</sup>, 2<sup>(1/2)</sup> and H<sub>2</sub>O[^1] <svg><path/></svg>\n\nText.\n\n[^1]: Note.",
    );

    assert.deepEqual(
      postHeadingsIn(body()).map(({ title }) => title),
      ["10³⁶ m², 2^(1/2) and H₂O¹"],
    );
    await close();
  });

  it("names a box that was saved with a part of its class as the kind", async () => {
    const { close } = await openPost(CLASS_PART_BOXES);
    const boxes = [...page.querySelectorAll("blockquote")];

    assert.deepEqual(
      boxes.map((box) => [
        box.dataset["callout"],
        box.querySelector(".callout-title")?.textContent,
      ]),
      [
        ["warning", "warning"],
        ["note", "flag"],
        ["tip", "An own title"],
      ],
    );
    await close();
  });

  it("keeps every Highlight on its words where something is drawn beside them", async () => {
    await colored();

    for (const text of DRAWN_BESIDE) {
      const stored = projectText(text);
      const spans = spansOver(stored);
      const { close } = await openPost(text, spans);

      assert.equal(projectDom(body()).text, stored);

      for (const { id, start, length } of spans) {
        assert.equal(
          lettersOf(markedText(body(), id)),
          lettersOf(wordsAt(stored, start, start + length)),
        );
      }

      await close();
    }
  });

  const expectUnmoved = (spans: ReadonlyArray<MarkSpan>): void => {
    const stored = projectText(DIAGRAM_POST);

    assert.equal(projectDom(body()).text, stored);

    for (const { id, start, length } of spans) {
      assert.equal(
        lettersOf(markedText(body(), id)),
        lettersOf(wordsAt(stored, start, start + length)),
      );
    }
  };

  it("takes a drawing from the frame of its diagram only, and moves no Highlight", async () => {
    const spans = spansOver(projectText(DIAGRAM_POST));
    const { close } = await openPost(DIAGRAM_POST, spans);
    const loaded = () => {
      page.querySelector("iframe")?.dispatchEvent(new window.Event("load"));

      return drawn();
    };

    assert.equal(page.querySelector("iframe")?.getAttribute("sandbox"), "allow-scripts");
    await loaded();

    const { text, turn } = DrawRequestSchema.parse(FRAME.postMessage.mock.lastCall?.[0]);
    const answer = { ...ANSWER, data: { ...ANSWER.data, turn } };

    assert.equal(text, CHART);
    expectUnmoved(spans);

    for (const wrong of [
      { ...answer, source: { ...FRAME } },
      { ...answer, source: null },
      { ...answer, origin: "https://threadsift.example.com" },
      { ...answer, data: { ...answer.data, width: 1e6 } },
      { ...answer, data: { ...answer.data, html: "<p>" } },
      { ...answer, data: { ...answer.data, turn: turn - 1 } },
    ]) {
      await say(wrong);
      assert.equal(page.querySelectorAll("[data-drawn]").length, 0);
    }

    await say(answer);
    assert.ok(page.querySelector("[data-drawn]"));
    expectUnmoved(spans);

    await loaded();
    assert.equal(page.querySelectorAll("[data-drawn], iframe").length, 0);
    expectUnmoved(spans);
    await close();
  });

  it("shows the code of a diagram that never answers, and takes its frame away", async () => {
    const pass = heldTimers();
    const { close } = await openPost(DIAGRAM_POST);

    assert.ok(page.querySelector("iframe"));
    pass();
    await drawn();
    assert.equal(page.querySelectorAll("iframe, [data-drawn], [data-waiting]").length, 0);
    assert.equal(projectDom(body()).text, projectText(DIAGRAM_POST));
    await close();
  });

  it("shows a Highlight of a formula on the drawn formula", async () => {
    await colored();

    for (const [text, count] of FORMULAS) {
      const stored = projectText(text);
      const whole = { id: 1000, start: 0, length: codePointCount(stored) };
      const spans = [whole, ...spansOver(stored)];
      const { close } = await openPost(text, spans);
      const formulas = page.querySelectorAll(".formula-in");

      assert.equal(formulas.length, count, text);

      for (const formula of formulas) {
        const ids = (part: string) =>
          Array.from(formula.querySelectorAll<HTMLElement>(`${part} mark`)).flatMap((mark) =>
            markIds(mark),
          );

        assert.deepEqual(new Set(ids(".formula-drawn")), new Set(ids(".formula-tex")));
        assert.ok(ids(".formula-drawn").includes(whole.id));
      }

      await close();
    }
  });

  it("places a new selection on its words where something is drawn beside them", async () => {
    await colored();

    for (const text of DRAWN_BESIDE) {
      const stored = projectText(text);
      const { close } = await openPost(text);
      const nodes = textsOf(body()).filter(({ data }) => data.trim() !== "");

      for (const [at, first] of nodes.entries()) {
        for (const last of nodes.slice(at, at + 4)) {
          const chosen = nodes.slice(at, nodes.indexOf(last) + 1);
          const from = afterHalf(first);
          const range = {
            intersectsNode: (other: Text) => chosen.includes(other),
            startContainer: first,
            startOffset: from,
            endContainer: last,
            endOffset: last.length,
          };

          assert.ok(isRange(range));

          const span = projectDom(body()).spanOf(range);
          const words = chosen.map(({ data }) => data).join("");

          assert.ok(span);
          assert.equal(
            lettersOf(wordsAt(stored, span.start, span.end)),
            lettersOf(words.slice(from)),
          );
        }
      }

      await close();
    }
  });
});
