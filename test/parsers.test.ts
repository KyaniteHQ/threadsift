import assert from "node:assert/strict";

import { parseHTML } from "linkedom";
import { describe, it } from "vitest";

import { nameBoxes } from "../src/core/contract/article-boxes.ts";
import { keepShortEnds } from "../src/core/contract/article-ends.ts";
import { renameContentParts } from "../src/core/contract/article-names.ts";
import { repairNotes } from "../src/core/contract/article-notes.ts";
import { catalogKey } from "../src/core/contract/catalog-key.ts";
import { readArticle, readTitle } from "../src/core/kernel/article.ts";

const PARAGRAPH =
  "A tear in the middle of a page is what a plain file copy risks when a writer is busy, so the safe route is the online backup command followed by a check that the copy opens.";

const HTML = `<!doctype html>
<html lang="en">
  <head>
    <title>Backing up SQLite safely</title>
    <meta name="author" content="Ada Example">
    <meta property="article:published_time" content="2026-03-04T10:00:00Z">
  </head>
  <body>
    <nav><a href="/">Home</a><a href="/pricing">Pricing and plans</a></nav>
    <article>
      <h1>Backing up SQLite safely</h1>
      ${Array.from({ length: 5 }, () => `<p>${PARAGRAPH}</p>`).join("\n")}
    </article>
    <footer>Subscribe to our newsletter for weekly offers</footer>
  </body>
</html>`;

const SHORT_ENDS: ReadonlyArray<readonly [name: string, end: string, stored: string]> = [
  [
    "with a link",
    '<h2 id="further-reading">Further reading</h2><ul><li><a href="/check">Check a copy</a></li></ul>',
    "## Further reading\n\n- [Check a copy](https://example.com/check)",
  ],
  [
    "without a link",
    '<h2 id="next-steps">Next steps</h2><p>Turn the signature on.</p>',
    "## Next steps\n\nTurn the signature on.",
  ],
  [
    "whose heading has a box of its own",
    '<div><h3 id="save-time">Save time</h3></div><ul><li>Copy at night.</li></ul>',
    "### Save time\n\n- Copy at night.",
  ],
  [
    "inside a section",
    '<section id="save-time"><h2>Save time</h2><p>Copy at night.</p></section>',
    "## Save time\n\nCopy at night.",
  ],
  [
    "with a formula",
    `<h2 id="the-area">The area</h2><p>It is <span class="MathJax" data-mathml="<math><msup><mi>x</mi><mn>2</mn></msup></math>">x2</span>.</p>`,
    "## The area\n\nIt is $x^{2}$.",
  ],
  [
    "above the notes",
    '<p>A claim<sup><a href="#user-content-fn-1" id="user-content-fnref-1" data-footnote-ref>1</a></sup>.</p><h2 id="save-time">Save time</h2><p>Copy at night.</p><section data-footnotes class="footnotes"><h2 class="sr-only" id="footnote-label">Footnotes</h2><ol><li id="user-content-fn-1"><p>A source.</p></li></ol></section>',
    "## Save time\n\nCopy at night.\n\n[^1]: A source.",
  ],
];

const CLUTTER_ENDS: ReadonlyArray<readonly [name: string, end: string]> = [
  [
    "that is hidden",
    `<div style="color:red; display : none">${`<p>${PARAGRAPH}</p>`.repeat(5)}<h2 id="more-info">More info</h2><p>A <b>hidden</b> end.</p></div>`,
  ],
  [
    "that cannot be seen",
    '<h2 id="more-info">More info</h2><p style="opacity:0">A <b>hidden</b> end.</p>',
  ],
  ["whose heading has no name", "<h2>Our people</h2><p><b>Ada</b> and Bob run this site.</p>"],
  [
    "that asks for an address",
    '<h2 id="stay-close">Stay close</h2><p>Get our <b>newsletter</b> each week.</p>',
  ],
  [
    "with a button",
    '<h2 id="get-it-now">Get it now</h2><div><p>Only today.</p><button>Buy</button></div>',
  ],
  [
    "about the author",
    '<h2 id="about-the-author">About the author</h2><p><a href="/ada">Ada</a> writes.</p>',
  ],
];

const BOXES: ReadonlyArray<readonly [site: string, html: string, stored: string]> = [
  [
    "an RFC",
    '<aside id="section-4.2-2"><p id="section-4.2-2.1"><strong>Note:</strong> The fragment is no part of the scheme.</p></aside>',
    "> [!note] Note\n> The fragment is no part of the scheme.",
  ],
  [
    "an RFC at httpwg.org",
    '<aside><div id="rfc.section.4.2.p.2.1"><p>Note: The fragment is no part of the scheme.</p></div></aside>',
    "> [!note] Note\n> The fragment is no part of the scheme.",
  ],
  [
    "the W3C",
    '<aside class="example" id="example-2"><div class="marker">Example 2</div><p>A page of a shop.</p></aside>',
    "> [!example] Example 2\n> A page of a shop.",
  ],
  [
    "web.dev",
    '<devsite-content><aside class="key-point"><b>Key point:</b> Stable metrics can be retired.</aside></devsite-content>',
    "> [!important] Key point\n> Stable metrics can be retired.",
  ],
  [
    "the docs of Google",
    '<devsite-content><aside class="warning"><!-- box --><p><b>Warning</b>: The file hides no page.</p></aside></devsite-content>',
    "> [!warning] Warning\n> The file hides no page.",
  ],
  [
    "the docs of Cloudflare",
    '<aside role="note" aria-label="Empty queues" class="aside-card flex" style="--_c: var(--nb-warning);"><span aria-hidden="true"><svg></svg></span><div><p class="m-0">Empty queues</p><div class="aside-card-body"><p>Each retry is a read.</p></div></div></aside>',
    "> [!caution] Empty queues\n> Each retry is a read.",
  ],
  [
    "the docs of GitHub",
    '<div class="ghd-alert ghd-alert-success"><p class="ghd-alert-title"><svg></svg>Hinweis</p> <p>Ask the owner of the repository.</p></div>',
    "> [!tip] Hinweis\n> Ask the owner of the repository.",
  ],
  [
    "Starlight",
    '<aside aria-label="Tip" class="starlight-aside starlight-aside--tip"><p class="starlight-aside__title" aria-hidden="true">Tip</p><div class="starlight-aside__content"><p>Use a slot here.</p></div></aside>',
    "> [!tip] Tip\n> Use a slot here.",
  ],
];

async function dated(published: string): Promise<number | null> {
  const page = HTML.replace("2026-03-04T10:00:00Z", published);

  return (await readArticle(page, "https://example.com/backup")).postedAt;
}

function articleWithEnd(end: string) {
  const page = HTML.replace("</article>", `${`<p>${PARAGRAPH}</p>`.repeat(5)}${end}</article>`);

  return readArticle(page, "https://example.com/backup");
}

describe("the parsers turn literal input into the values the library stores", () => {
  it("reads the title, author, date and body text of an article from its HTML", async () => {
    const reading = await readArticle(HTML, "https://example.com/backing-up-sqlite");

    assert.equal(reading.title, "Backing up SQLite safely");
    assert.equal(reading.author, "Ada Example");
    assert.equal(reading.postedAt, Date.parse("2026-03-04T10:00:00Z"));
    assert.ok(reading.words >= 100);
    assert.ok(reading.postText.includes(PARAGRAPH));
    assert.equal(reading.postText.includes("Pricing and plans"), false);
    assert.equal(reading.postText.includes("Subscribe to our newsletter"), false);
  });

  it("keeps the video of an article as a link in its text", async () => {
    const video = "https://example.com/tour.mp4";
    const page = HTML.replace(
      "</article>",
      `<video src="${video}"></video><p>${PARAGRAPH}</p></article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    assert.ok(postText.includes(video));
  });

  it("keeps a playlist and a live stream of an article as links that open", async () => {
    const page = HTML.replace(
      "</article>",
      `<iframe src="https://www.youtube.com/embed/videoseries?list=PL1"></iframe>
      <iframe src="https://www.youtube.com/embed/live_stream?channel=UC1"></iframe>
      <p>${PARAGRAPH}</p></article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    assert.ok(postText.includes("(https://www.youtube.com/playlist?list=PL1)"));
    assert.ok(postText.includes("(https://www.youtube.com/embed/live_stream?channel=UC1)"));
  });

  it("keeps a video that the page loads later as a link in its text", async () => {
    const page = HTML.replace(
      "</article>",
      `<iframe src="about:blank" data-src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>
      <iframe data-lazy-src="https://player.vimeo.com/video/76979871"></iframe>
      <video><source data-src="/tour.mp4"></video>
      <p>${PARAGRAPH}</p></article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    for (const link of [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://vimeo.com/76979871",
      "https://example.com/tour.mp4",
    ]) {
      assert.ok(postText.includes(`(${link})`), link);
    }
  });

  it("keeps a table with merged cells as a table, with every cell in its column", async () => {
    const page = HTML.replace(
      "</article>",
      `<table>
        <tr><th rowspan="2">Plan</th><th colspan="2">Price</th></tr>
        <tr><td>Month</td><td>Year</td><td>Seats</td></tr>
        <tr><td colspan="1000">Prices without tax</td></tr>
        <tr><td ROWSPAN="0">Team</td><td>4</td><td>40</td><td>5</td></tr>
        <tr><td>6</td><td>60</td><td>9</td></tr>
      </table><p>${PARAGRAPH}</p></article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    const table = [
      "| Plan | Price |  |  |",
      "| --- | --- | --- | --- |",
      "|  | Month | Year | Seats |",
      "| Prices without tax |  |  |  |",
      "| Team | 4 | 40 | 5 |",
      "|  | 6 | 60 | 9 |",
    ];

    assert.ok(postText.includes(table.join("\n")), postText);
  });

  it("keeps the table rows inside a form", async () => {
    const page = HTML.replace(
      "</article>",
      `<table><form><tr><td>Plan</td><td>Price</td></tr></form><tr><td>Team</td><td>4</td></tr></table>
      <p>${PARAGRAPH}</p></article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    assert.ok(postText.includes("| Plan | Price |\n| --- | --- |\n| Team | 4 |"), postText);
  });

  it.for(BOXES)("keeps a box of %s with its kind and its title", async ([, box, stored]) => {
    const page = HTML.replace("</article>", `${box}<p>${PARAGRAPH}</p></article>`);
    const { postText } = await readArticle(page, "https://example.com/backup");

    assert.ok(postText.includes(`\n\n${stored}\n\n${PARAGRAPH}`), postText);
  });

  it("keeps the words of a box in a table cell, and no other part at the side", async () => {
    const page = HTML.replace(
      "</article>",
      `<table><tr><td>File</td><td>Use</td></tr><tr><td>robots.txt</td><td>For crawlers.<aside id="section-2-3"><p id="section-2-3.1"><b>Note</b>: It hides no page.</p></aside></td></tr></table>
      <aside><p>Most read</p><p>Ten offers of the week</p></aside><aside class="note promo">Sign up now</aside>
      <p>${PARAGRAPH}</p></article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    assert.ok(postText.includes("For crawlers.<br>**Note**: It hides no page. |"), postText);
    assert.equal(/Most read|Sign up now|\[!/u.test(postText), false);
  });

  it.for([
    ["a class", '<aside id="section-promo" class="sidebar promo">Save half of the price</aside>'],
    [
      "the id of a box and a class",
      '<aside id="section-2-3" class="widget"><p id="section-2-3.1">Save half of the price</p></aside>',
    ],
    [
      "a name for a number",
      '<aside id="section-promo"><p id="section-promo.1">Save half of the price</p></aside>',
    ],
    [
      "a named part",
      '<aside><div id="section-most-read"><p>Save half of the price</p></div></aside>',
    ],
    [
      "a hidden box",
      '<aside hidden id="section-2-3"><p id="section-2-3.1">Save half of the price</p></aside>',
    ],
    [
      "a hidden box in a cell",
      '<table><tr><td>File</td><td>Use<aside hidden id="section-2-3"><p id="section-2-3.1">Save half of the price</p></aside></td></tr></table>',
    ],
    ["a class that Google uses too", '<aside class="special">Save half of the price</aside>'],
    [
      "an example without a title",
      '<aside class="example">Save <span class="marker">half</span> of the price</aside>',
    ],
  ])("takes no part at the side with %s for a box", async ([, part]) => {
    const page = HTML.replace("</article>", `${part}<p>${PARAGRAPH}</p></article>`);
    const { postText } = await readArticle(page, "https://example.com/backup");

    assert.equal(/of the price|\[!/u.test(postText), false, postText);
  });

  it.for([
    [
      "a list",
      "note",
      "<ul><li><strong>Free plan:</strong> 100 requests a day.</li><li><strong>Paid plan:</strong> no limit.</li></ul>",
      "> [!note] Note\n> - **Free plan:** 100 requests a day.\n> - **Paid plan:** no limit.",
    ],
    [
      "code",
      "note",
      "<pre><code>note: candidate function not viable</code></pre>",
      "> [!note] Note\n> ```\n> note: candidate function not viable\n> ```",
    ],
    [
      "a quotation",
      "note",
      "<blockquote><p>Note: the words of another.</p></blockquote>",
      "> [!note] Note\n> > Note: the words of another.",
    ],
    [
      "a later paragraph",
      "note",
      "<p>Read this.</p><p><b>Note:</b> it is long.</p>",
      "> [!note] Note\n> Read this.\n> \n> **Note:** it is long.",
    ],
    [
      "a box of another kind",
      "warning",
      "<p>Note: the file is public.</p>",
      "> [!warning] Warning\n> Note: the file is public.",
    ],
  ])("leaves the words of %s in a box as they are", async ([, kind, words, stored]) => {
    const page = HTML.replace(
      "</article>",
      `<devsite-content><aside class="${kind}">${words}</aside></devsite-content><p>${PARAGRAPH}</p></article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    assert.ok(postText.includes(`\n\n${stored}\n\n`), postText);
  });

  it.for(SHORT_ENDS)("keeps a short last section %s", async ([, end, stored]) => {
    const { postText } = await articleWithEnd(end);

    assert.ok(postText.endsWith(stored), postText);
  });

  it.for(CLUTTER_ENDS)("leaves out a short end %s", async ([, end]) => {
    const { postText } = await articleWithEnd(end);

    assert.ok(postText.endsWith(PARAGRAPH), postText);
  });

  it("keeps a long box and the short last section after it", async () => {
    const { postText } = await articleWithEnd(
      `<aside id="section-2-3"><p id="section-2-3.1"><b>Note:</b> ${PARAGRAPH}</p></aside><h2 id="sign-again">Sign again</h2><p>Turn the signature on.</p>`,
    );

    assert.ok(
      postText.endsWith(
        `> [!note] Note\n> ${PARAGRAPH}\n\n## Sign again\n\nTurn the signature on.`,
      ),
      postText,
    );
  });

  it("keeps a link around a picture, a title and a date as one link", async () => {
    const page = HTML.replace(
      "</article>",
      `<ul><li><a href="https://example.com/kids"><img src="https://example.com/kids.jpg" alt="A phone" width="600" height="400"><div>Phones for children</div><p>15 days<br>ago</p></a></li></ul>
      <figure><a href="https://example.com/map"><img src="https://example.com/map.jpg" alt="A map" width="600" height="400"><p>A map of the schools</p><p>16 days<br>ago</p></a><figcaption>Schools</figcaption></figure>
      <p>${PARAGRAPH}</p>
      <a href="https://example.com/code"><p>A sample</p><pre><code>x = 1</code></pre></a>
      <p>${PARAGRAPH}</p></article>`,
    );
    const { postText, images } = await readArticle(page, "https://example.com/backup");

    assert.ok(
      postText.includes(
        "- [![A phone](https://example.com/kids.jpg) Phones for children 15 days ago](https://example.com/kids)\n",
      ),
      postText,
    );
    assert.ok(
      postText.includes(
        "[![A map](https://example.com/map.jpg) A map of the schools 16 days ago](https://example.com/map)",
      ),
      postText,
    );
    assert.ok(postText.includes("Schools"), postText);
    assert.ok(postText.includes("```\nx = 1\n```"), postText);
    assert.equal(images.length, 2);
  });

  it("keeps the words of neighbouring cells apart in a table that only does page layout", async () => {
    const page = HTML.replace(
      "</article>",
      `<table>
        <tr>Loose words<td>Left</td><td>Right</td></tr>
        <tr><td>1.</td><td>Next row</td></tr>
        <tr><td><table><tr><td>Plan</td><td>Price</td></tr></table></td></tr>
      </table>
      <div><b>Title</b><table><tr><td>First</td></tr><tr><td>Second</td></tr></table>after</div>
      <a href="/more"><table><tr><td>One</td></tr><tr><td>Two</td></tr></table></a>
      <table class="highlight"><tr><td>x = 1</td></tr><tr><td>y = 2</td></tr></table>
      <p>${PARAGRAPH}</p></article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    for (const shown of [
      "Loose words\n\nLeft Right\n\n1\\. Next row\n\n| Plan | Price |",
      "**Title**\n\nFirst\n\nSecond\n\nafter",
      "[One Two](https://example.com/more)",
      "```\nx = 1\ny = 2\n```",
    ]) {
      assert.ok(postText.includes(shown), postText);
    }
  });

  it("keeps the words of a table with merged cells that would grow far beyond its page", async () => {
    const page = HTML.replace(
      "</article>",
      `<table><tr>${"<th>H</th>".repeat(300)}</tr>
        ${'<tr><td colspan="300">Sum</td></tr>'.repeat(300)}
        <tr><td colspan="300">Last row</td></tr></table><p>${PARAGRAPH}</p></article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    assert.ok(postText.includes("Last row"));
    assert.ok(postText.length <= page.length, String(postText.length));
  });

  it("keeps the sections, terms and links of a page whose names look like clutter", async () => {
    const page = HTML.replace(
      "</article>",
      `<section id="style"><h2>Style</h2><p>${PARAGRAPH}</p>
        <section id="comments"><span id="old-name"></span><h3>Comments¶</h3><p>Write comments as complete sentences.</p></section>
        <section id="next-steps"><h3>Next steps</h3><p>Publish the finished package to the index.</p></section>
      </section>
      <div id="tags"><section id="section-3.4"><h3><a href="#section-3.4">3.4. </a><a href="#name-tags">Tagging of Items</a></h3><p>An item can be enclosed by a tag.</p></section></div>
      <div id="content"><section id="section-6.4"><h3>6.4. Content</h3><p>Messages transfer a representation.</p></section></div>
      <h3 id="title">Title</h3><p>The title names the page.</p>
      <dl><dt id="sqlite3.register_adapter">register_adapter(type, adapter)</dt><dd>Registers an adapter.</dd></dl>
      <p>This part replaces <a class="xref" href="#RFC7230">RFC 7230</a> and follows <a href="#main-idea">the main idea</a> of it.</p>
      </article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    for (const kept of [
      PARAGRAPH,
      "complete sentences",
      "finished package",
      "3.4. Tagging of Items",
      "enclosed by a tag",
      "transfer a representation",
      "### Title",
      String.raw`register\_adapter(type, adapter)`,
      "replaces [RFC 7230](#RFC7230) and follows [the main idea](https://example.com/backup#main-idea) of it",
    ]) {
      assert.ok(postText.includes(kept), `${kept}\n${postText}`);
    }
  });

  it("leaves out the replies and the related links under an article", async () => {
    const page = HTML.replace(
      "</article>",
      `<section id="sources"><h2>Sources</h2><p>${PARAGRAPH}</p></section>
      <section id="related-articles"><h2>Related articles</h2><ul><li><a href="/a">Ten ways to lose a disk</a></li></ul></section>
      <section id="comments"><h2>Comments</h2><div id="comment-7"><p>First reply of a reader.</p></div></section>
      </article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    assert.ok(postText.includes("## Sources"), postText);
    assert.doesNotMatch(postText, /lose a disk|First reply/u);
  });

  it("keeps the last section of an article whose advert, related articles and replies follow without a mark", async () => {
    const page = HTML.replace(
      "</article>",
      `<section id="sources"><h2>Sources</h2><p>Book by Jane.</p></section>
      <section id="advertisement"><h2>Advertisement</h2><p>Buy this product now and save money.</p></section>
      <section id="related-articles"><h2>Related articles</h2><p><a href="/a">Ten ways to lose a disk</a> Learn how you can avoid these mistakes.</p></section>
      <section id="comments"><h2>Comments</h2><p>Anne wrote: I loved this article.</p></section>
      </article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    assert.ok(postText.includes("Book by Jane."), postText);
    assert.doesNotMatch(postText, /save money|lose a disk|Anne wrote/u);
  });

  it("keeps the notes of an article whose notes have numbered headings", async () => {
    const page = HTML.replace(
      "</article>",
      `<p>A claim<sup><a href="#fn1">1</a></sup> and another<sup><a href="#fn2">2</a></sup>.</p>
      <div><div id="fn1"><h3>1. Alpha</h3><p>First explanation.</p></div>
      <div id="fn2"><h3>2. Beta</h3><p>Second explanation.</p></div></div></article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    assert.match(postText, /A claim\[\^1\] and another\[\^2\]/u);
    assert.equal(postText.split("First explanation.").length, 2);
  });

  it("stores a definition once when a panel lists its places by number", async () => {
    const definitions = ["audio", "video", "image"].map(
      (term) =>
        `<dt><dfn id="dfn-${term}">${term}</dfn></dt><dd><p>The ${term} <a href="#dfn-page" id="ref-for-dfn-${term}-2">page</a>. ${PARAGRAPH}</p></dd>`,
    );
    const panels = ["audio", "video", "image"].map(
      (term) =>
        `<div class="dfn-panel" hidden><a href="#dfn-${term}">Permalink</a><ul><li><a href="#ref-for-dfn-${term}-1">§ 1. Terms</a> <a href="#ref-for-dfn-${term}-2">(2)</a></li></ul></div>`,
    );
    const page = HTML.replace(
      "</article>",
      `<div><dl>${definitions.join("")}</dl></div>${panels.join("")}</article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    assert.equal(postText.split("The video").length, 2);
    assert.doesNotMatch(postText, /\[\^/u);
  });

  it("keeps a link of a standard that is only a section number", async () => {
    const page = HTML.replace(
      "</article>",
      `<p>See Sections <a class="internal xref" href="#flow">4.1</a> and <a class="internal xref" href="#changes">B.2</a> <a class="xref" href="#here">¶</a>. ${PARAGRAPH}</p></article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    assert.match(postText, /Sections \[4\.1\]\([^)]*#flow\) and \[B\.2\]\([^)]*#changes\)/u);
    assert.doesNotMatch(postText, /¶/u);
  });

  it.for([
    [
      "an older",
      (number: number) =>
        `<a class="footnote-reference" href="#n${String(number)}" id="m${String(number)}">[${String(number)}]</a>`,
      '<dl class="footnote"><dt class="label" id="n1">[<a href="#m1">1</a>]</dt><dd>The first source.</dd><dt class="label" id="n2">[<a href="#m2">2</a>]</dt><dd>The second source.</dd></dl>',
    ],
    [
      "a newer",
      (number: number) =>
        `<a class="footnote-reference" href="#n${String(number)}" id="m${String(number)}" role="doc-noteref"><span>[</span>${String(number)}<span>]</span></a>`,
      '<aside class="footnote-list"><aside class="footnote" id="n1" role="doc-footnote"><span class="label"><span>[</span><a href="#m1">1</a><span>]</span></span><p>The first source.</p></aside><aside class="footnote" id="n2" role="doc-footnote"><span class="label">[2]</span><span class="backrefs">(<a href="#m2">1</a>,<a href="#m2">2</a>)</span><p>The second source.</p></aside></aside>',
    ],
  ] as const)("keeps the notes and marks of %s Python manual", async ([, mark, notes]) => {
    const page = HTML.replace(
      "</article>",
      `<section><p>One claim ${mark(1)}. ${PARAGRAPH}</p><p>Another claim ${mark(2)}. ${PARAGRAPH}</p>${notes}</section></article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    assert.match(postText, /One claim \[\^1\]\..*\n\nAnother claim \[\^2\]\./u);
    assert.ok(
      postText.endsWith("[^1]: The first source.\n\n[^2]: The second source."),
      postText.slice(-200),
    );
  });

  it.for([
    [
      "figures",
      '<div id="t7"><figure><pre>Drawing seven</pre></figure></div><div id="t8"><figure><pre>Drawing eight</pre></figure></div><p>Figures <a href="#t7">7</a> and <a href="#t8">8</a> agree.</p>',
      "Figures 7 and 8 agree.",
      "Drawing seven",
    ],
    [
      "steps of its own list",
      '<ol><li id="t7">Open the copy.</li><li id="t8">Close the copy.</li><li>Go to step <a href="#t7">1</a> or step <a href="#t8">2</a>.</li></ol>',
      "Go to step 1 or step 2.",
      "Open the copy.",
    ],
    [
      "sources that are no notes",
      '<div><p>Ada <a id="t7" href="#s1">[1]</a> wrote it.</p><p>Bob <a id="t8" href="#s2">[2]</a> read it.</p></div><table><tr><td id="s1"><a href="#t7">1</a></td><td>Book</td></tr><tr><td id="s2"><a href="#t8">2</a></td><td>Paper</td></tr></table>',
      "| 1 | Book |",
      "wrote it.",
    ],
  ])("stores a part once when a number links to %s", async ([, parts, kept, once]) => {
    const page = HTML.replace("</article>", `<section>${parts}</section></article>`);
    const { postText } = await readArticle(page, "https://example.com/backup");

    assert.ok(postText.includes(kept ?? ""), postText);
    assert.equal(postText.split(once ?? "").length, 2, postText);
    assert.doesNotMatch(postText, /\[\^/u);
  });

  it.for([
    [
      "in one list item with the text",
      '<ul><li><p>One claim<sup><a id="m1" href="#n1">1</a></sup> and another<sup><a id="m2" href="#n2">2</a></sup>.</p><div><p id="n1">The first source.</p><p id="n2">The second source.</p></div></li></ul>',
      "[^1]: The first source.",
    ],
    [
      "that name only a page",
      '<p>One claim<sup><a id="m1" href="#n1">1</a></sup> and another<sup><a id="m2" href="#n2">2</a></sup>.</p><div><p id="n1">1 p. 45.</p><p id="n2">2 § 12.</p></div>',
      "p. 45.",
    ],
  ])("keeps the marks of notes %s", async ([, parts, note]) => {
    const page = HTML.replace("</article>", `<section>${parts}</section></article>`);
    const { postText } = await readArticle(page, "https://example.com/backup");

    assert.match(postText, /One claim\[\^1\] and another\[\^2\]/u);
    assert.ok(postText.includes(note ?? ""), postText);
  });

  it("keeps a list with the class of notes whose parts are no notes", async () => {
    const page = HTML.replace(
      "</article>",
      `<section><dl class="footnote"><dt>Term alpha</dt><dd>The first meaning.</dd></dl><p>${PARAGRAPH}</p></section></article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    assert.match(postText, /Term alpha[^]*The first meaning\./u);
  });

  it("leaves out hidden notes", async () => {
    const page = HTML.replace(
      "</article>",
      `<section><p>${PARAGRAPH}</p><aside class="footnote-list" hidden><aside class="footnote" id="n1"><p>A hidden source.</p></aside></aside></section></article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    assert.doesNotMatch(postText, /hidden source/u);
  });

  it("keeps a numbered link to another page", async () => {
    const page = HTML.replace(
      "</article>",
      `<section><figure id="f1"><p>Drawing one.</p></figure><figure id="f2"><p>Drawing two.</p></figure><p>Compare <a href="https://example.org/doc#f1">1</a> and <a href="https://example.org/doc#f2">2</a>. ${PARAGRAPH}</p></section></article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    assert.ok(
      postText.includes("[1](https://example.org/doc#f1) and [2](https://example.org/doc#f2)"),
      postText,
    );
  });

  it("keeps the real notes of a page that also numbers its sections", async () => {
    const sections = ["1", "2", "3", "4", "5", "6"];
    const page = HTML.replace(
      "</article>",
      `${sections.map((number) => `<h2 id="s${number}">Part ${number}</h2><p>See <a href="#s${number}">${number}</a>. ${PARAGRAPH}</p>`).join("")}
      <p>One claim<sup><a href="#n1">1</a></sup> and another<sup><a href="#n2">2</a></sup>.</p>
      <div id="footnotes"><p id="n1">The first source.</p><p id="n2">The second source.</p></div></article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    assert.match(postText, /One claim\[\^1\] and another\[\^2\]/u);
    assert.match(postText, /\[\^1\]: The first source\.\n\n\[\^2\]: The second source\./u);
  });

  it("leaves each element of a page in its place, because Defuddle pairs the copy with the page", () => {
    const { document } = parseHTML(
      `<html><body><h2><a href="#s">2.</a> <a href="#t">Network</a></h2><p>Text.</p>${BOXES.map(([, box]) => box).join("")}<table><tr><td><aside id="section-2-3"><p id="section-2-3.1"><b>Note:</b> Text.</p></aside></td></tr></table>${`<p>${PARAGRAPH}</p>`.repeat(5)}<dl class="footnote"><dt class="label" id="n1">[<a href="#m1">1</a>]</dt><dd>A source.</dd></dl><h2 id="next-steps">Next steps</h2><p>Copy.</p></body></html>`,
    );
    const count = document.querySelectorAll("*").length;

    nameBoxes(document);
    keepShortEnds(document, false);
    repairNotes(document, "https://example.com/backup");
    renameContentParts(document, "https://example.com/backup");

    assert.equal(document.querySelector("h2 a[href]"), null);
    assert.equal(document.querySelectorAll("*").length, count);
  });

  it("reads the date of an article whose time zone has no colon", async () => {
    const page = HTML.replace("10:00:00Z", "13:00:00+0300");
    const { postedAt } = await readArticle(page, "https://example.com/backup");

    assert.equal(postedAt, Date.parse("2026-03-04T10:00:00Z"));
  });

  it("reads the date of an article whose time has no seconds, and none without a time zone", async () => {
    assert.equal(await dated("2026-03-04T10:00Z"), Date.parse("2026-03-04T10:00:00Z"));
    assert.equal(await dated("2026-03-04T13:00+03:00"), Date.parse("2026-03-04T10:00:00Z"));
    assert.equal(await dated("2026-03-04T10:00"), null);
  });

  it("reads the date of an article in the forms that other page makers write", async () => {
    const instant = Date.parse("2026-03-04T10:00:00Z");

    for (const published of [
      "2026-03-04 13:00:00+03:00",
      "2026-03-04 10:00:00 +0000 UTC",
      "٢٠٢٦-٠٣-٠٤T١٣:٠٠:٠٠+0300",
      "2026-03-04T05:00:00-05:00, 2026-03-04T10:00:00+00:00",
    ]) {
      assert.equal(await dated(published), instant, published);
    }

    assert.equal(await dated("2026/03/04"), Date.parse("2026-03-04T00:00:00Z"));

    for (const published of ["2026-03-04 10:00:00", "03/04/2026", "2026/13/40", "4 Mar 2026"]) {
      assert.equal(await dated(published), null, published);
    }
  });

  it("gives Topics and Tags that differ only in case, spacing or accent encoding one key", () => {
    const key = catalogKey("Machine Learning");

    assert.equal(catalogKey("  machine   LEARNING "), key);
    assert.equal(catalogKey("Café"), catalogKey("Café"));
    assert.notEqual(catalogKey("Machine Learning"), catalogKey("Machine Learnings"));
  });
});

it("gives no author when a page names only the number of an account", async () => {
  const page = HTML.replace(
    '<meta name="author" content="Ada Example">',
    '<meta property="article:author" content="262588213843476">',
  );

  assert.equal((await readArticle(page, "https://gist.github.com/ada/1")).author, null);
});

it("reads the title of a feed without its CDATA marks", () => {
  const feed = "<rss><channel><title><![CDATA[ Stories & more ]]></title></channel></rss>";

  assert.equal(readTitle(feed), "Stories & more");
});

it("bounds extracted titles without splitting a character", async () => {
  const title = "🌿".repeat(3000);
  const html = HTML.replace("Backing up SQLite safely", title);
  const expected = "🌿".repeat(1024) + "…";
  assert.equal(readTitle(html), expected);
  assert.equal((await readArticle(html, "https://example.com/long")).title, expected);
});
