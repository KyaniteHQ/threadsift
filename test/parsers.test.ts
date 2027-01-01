import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { catalogKey } from "../src/core/contract/catalog-key.ts";
import { readArticle, readSuppliedPage, readTitle } from "../src/core/kernel/article.ts";
import { PageUnreadable } from "../src/core/kernel/page-unreadable.ts";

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

async function dated(published: string): Promise<number | null> {
  const page = HTML.replace("2026-03-04T10:00:00Z", published);

  return (await readArticle(page, "https://example.com/backup")).postedAt;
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

  it("reads the complete article at a total element depth of 150,000 and refuses more", async () => {
    const url = "https://example.com/backup";
    const page = `<html><body>
      <nav>${"<div>".repeat(96)}${"<span></span>".repeat(1450)}${"</div>".repeat(96)}</nav>
      <article>${`<p>${PARAGRAPH}</p>`.repeat(10)}<p>Last paragraph.</p></article>
      <footer></footer>
    </body></html>`;

    const { postText } = await readArticle(page, url);
    assert.equal(postText.split(PARAGRAPH).length - 1, 10);
    assert.ok(postText.endsWith("Last paragraph."));
    await assert.rejects(
      readArticle(page.replace("</footer>", "<br></footer>"), url),
      PageUnreadable,
    );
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

  it("keeps the rows inside a form and the words of neighbouring cells of a layout table apart", async () => {
    const page = HTML.replace(
      "</article>",
      `<table><form><tr><td>Plan</td><td>Price</td></tr></form><tr><td>Team</td><td>4</td></tr></table>
      <table><tr><td>Left</td><td>Right</td></tr><tr><td><table><tr><td>a</td><td>b</td></tr></table></td></tr></table>
      <p>${PARAGRAPH}</p></article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    assert.ok(postText.includes("| Plan | Price |\n| --- | --- |\n| Team | 4 |"), postText);
    assert.ok(postText.includes("Left\n\nRight\n\n| a | b |"), postText);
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

  it("writes raised digits, line breaks in cells and the title of a drawing without tags", async () => {
    const page = HTML.replace(
      "</article>",
      `<p>10<sup>12</sup> and H<sub>2</sub>O, the XVIII<sup>e</sup> century.<sup><a href="#note">3</a></sup></p>
      <table><tr><th>Name</th><th>Use</th></tr><tr><td>INT<br>INTEGER<br><code>a&lt;br&gt;b</code></td><td>Counts</td></tr></table>
      <p>See this.</p><svg viewBox="0 0 500 150">
        <title>Growth &amp; loss</title>
        <desc>Two years</desc><g><text>2025</text><text>2026</text></g>
      </svg>
      <p>${PARAGRAPH}</p></article>`,
    );
    const { postText } = await readArticle(page, "https://example.com/backup");

    for (const shown of [
      '10¹² and H₂O, the XVIIIᵉ century.<sup><a href="#note">3</a></sup>',
      "| INT INTEGER `a<br>b` | Counts |",
      String.raw`\n\nGrowth \& loss: Two years\n\n`.replaceAll(String.raw`\n`, "\n"),
    ]) {
      assert.ok(postText.includes(shown), `${shown}\n${postText}`);
    }
  });

  it("leaves a tag that it cannot write as plain text with the same meaning", () => {
    for (const markdown of [
      "- 1.<sup>without tax</sup> today",
      'x<sup>[2](https://example.test/b)</sup> and y<sup><a href="#ref">1</a></sup>',
      '<svg viewBox="0 0 9 9"><title>Map</title><a href="https://example.test/b"><text>Visit</text></a></svg>',
      "https://example.test/path<sup>2</sup>, https://example.test/path.<sup>2</sup>",
      "x<sup>2</sup>www.example.test and a<sup>2</sup>b@example.test",
      "2<sup>(1/2)</sup>, x<sup>n + 1</sup>, 2<sup>1,000</sup> and C<sub>V</sub>",
      "x<sup>2 <n + 1> 3</sup> and x<sup>`<br>`</sup>",
      "x<sup>2<sub>3</sub></sup>, x<sup>1</sup><sup>2</sup> and x²<sup>3</sup>",
      "2*x<sup>2</sup>*y and _x_<sup>2</sup>_y_",
      "one<br>two",
      "| A | B |\n| --- | --- |\n| **a<br>** b | x<sup>2<br>3</sup> |",
      '<svg viewBox="0 0 9 9"><g><title>Part</title></g><text>10</text></svg>',
      "<svg><title>https://example.test</title></svg>",
      "## <svg><title>C #</title></svg>",
    ]) {
      assert.equal(readSuppliedPage({ markdown, title: "Tags" }).postText, markdown);
    }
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
