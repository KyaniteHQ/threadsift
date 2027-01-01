import assert from "node:assert/strict";

import { afterAll, describe, it } from "vitest";

import { readArticle } from "../src/core/kernel/article.ts";
import { PageUnreadable } from "../src/core/kernel/page-unreadable.ts";
import { threadPageReader } from "../src/targets/node/page-reader.ts";
import { workerPageReader } from "../src/targets/worker/page-reader.ts";

const URL_OF_PAGE = "https://example.com/backup";

const PARAGRAPH =
  "A tear in the middle of a page is what a plain file copy risks when a writer is busy, so the safe route is the online backup command followed by a check that the copy opens.";

const ARTICLE = `<article>${`<p>${PARAGRAPH}</p>`.repeat(10)}<p>Last paragraph.</p></article>`;

const container = threadPageReader();

const deadline = (): AbortSignal => AbortSignal.timeout(60_000);

function pageWith(nav: string, footer = ""): string {
  return `<html><body><nav>${nav}</nav>${ARTICLE}<footer>${footer}</footer></body></html>`;
}

function nestedTables(count: number, innermost: string): string {
  return `<html><body><article>${`<p>${PARAGRAPH}</p>`.repeat(5)}
    ${"<table><tr><td>Branch</td><td>".repeat(count)}${innermost}${"</td></tr></table>".repeat(count)}
  </article></body></html>`;
}

function unevenTable(cells: number, rows: number): string {
  const table = `<table><tr>${"<td>Key</td>".repeat(cells)}</tr>${"<tr><td>Value</td></tr>".repeat(rows)}</table>`;

  return pageWith("").replace("<p>Last paragraph.", `${table}<p>Last paragraph.`);
}

describe("a long page", () => {
  afterAll(() => {
    container.stop();
  });

  it("keeps its text in the container where the combined depth or the pictures are too much for the Worker", async () => {
    const deep = `${"<div>".repeat(96)}${"<span></span>".repeat(1450)}${"</div>".repeat(96)}`;
    const pictures = '<img src="/spacer.gif">'.repeat(512);

    for (const [page, over] of [
      [pageWith(deep), pageWith(deep, "<br>")],
      [pageWith(pictures), pageWith(pictures, '<img src="/last.gif">')],
    ] as const) {
      const { postText } = await workerPageReader.article(page, URL_OF_PAGE, deadline());

      assert.equal(postText.split(PARAGRAPH).length - 1, 10);
      assert.ok(postText.endsWith("Last paragraph."));
      await assert.rejects(workerPageReader.article(over, URL_OF_PAGE, deadline()), PageUnreadable);
      assert.equal((await container.article(over, URL_OF_PAGE, deadline())).postText, postText);
    }
  });

  it("is refused in the container when its structure would hold a thread for too long", async () => {
    const branch = `${"<div>".repeat(120)}${"</div>".repeat(120)}`;

    for (const page of [
      pageWith(branch.repeat(500)),
      pageWith('<img src="/a.gif">'.repeat(5001)),
    ]) {
      await assert.rejects(container.article(page, URL_OF_PAGE, deadline()), PageUnreadable);
    }
  });

  it("with tables nested 24 deep is read before its deadline", async () => {
    const page = nestedTables(24, "The innermost branch.");
    const { postText } = await container.article(page, URL_OF_PAGE, deadline());

    assert.ok(postText.includes("The innermost branch."));
    assert.equal(postText.split("Branch").length - 1, 24);
  });

  it("is refused when its tables have more than a million cells to fill, and keeps an uneven table", async () => {
    const { postText } = await readArticle(unevenTable(3, 1), URL_OF_PAGE);

    assert.ok(postText.includes("| Key | Key | Key |\n| --- | --- | --- |\n| Value |  |  |"));
    await assert.rejects(readArticle(unevenTable(1002, 1001), URL_OF_PAGE), PageUnreadable);
  });

  it("is refused when nested tables would make its text be read more than 10 times", async () => {
    const innermost = `<p>${`${PARAGRAPH} `.repeat(200)}</p>`;

    assert.ok((await readArticle(nestedTables(10, innermost), URL_OF_PAGE)).words > 0);
    await assert.rejects(readArticle(nestedTables(13, innermost), URL_OF_PAGE), PageUnreadable);
  });
});
