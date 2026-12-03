import { type Locator, type Page, expect, test } from "@playwright/test";

import { ADD_LABEL, CARD_TITLES, PASTE_LABEL } from "../web/src/text.ts";
import { emptyLibraryLayout, mastheadFlow, setUp, signOutAndIn } from "./access-flow.ts";
import { expectAnswerHeaders, watchContext } from "./document-checks.ts";
import { importList, importListAgain, startStaleList } from "./import-flow.ts";
import { type TopicCase, openIndex, openTopicPage, phoneRailTarget } from "./index-flow.ts";
import { failedLoadMore, logDaysAcrossMidnight, logFlow } from "./log-flow.ts";
import {
  markReadTwice,
  readXThread,
  readerMotion,
  readerWithoutProvider,
  refusedWhileRestoreHolds,
  retryStaleReader,
} from "./reader-flows.ts";
import { noReaderWithoutMatches, readSavedPage } from "./saved-page-flow.ts";
import { screenSteps } from "./screen-steps.ts";

const X_LINK = "https://x.com/someone/status/1234567890";

const X_ROW = "x.com/i/status/1234567890";

const ARTICLE_LINK = "https://example.com/guides/backing-up-sqlite";

const ARTICLE_TITLE = "Backing up SQLite";

const SENTENCE =
  "Copying the database file while the writer is busy can tear a page, so take the copy with the online backup command instead.";

const ARTICLE_TEXT = Array.from({ length: 8 }, () => SENTENCE).join("\n\n");

const DOTTED_TOPIC: TopicCase = {
  link: "https://example.com/guides/node-streams",
  name: "Node.js",
  itemTitle: "Streams in Node",
  summary: "Streams move data in chunks.\nBackpressure keeps memory flat.",
  address: /\/topics\/node%2Ejs$/u,
};

const DOTS_ONLY_TOPIC: TopicCase = {
  link: "https://example.com/guides/dots",
  name: "..",
  itemTitle: "Two dots",
  summary: "The Topic is made of two dots.",
  address: /\/topics\/~%2E%2E$/u,
};

const UNRELATED_TOPIC: TopicCase = {
  link: "https://example.com/guides/no-provider",
  name: "Backups",
  itemTitle: "A Digest sent with the Paste",
  summary: "A caller sent this Digest.",
  address: /\/topics\/backups$/u,
};

const INDEXED_TOPIC: TopicCase = {
  link: "https://example.com/guides/indexing",
  name: "Indexing",
  itemTitle: "One item on the Index",
  summary: "The Index lists every Topic.",
  address: /\/topics\/indexing$/u,
};

const ARTICLE = {
  link: ARTICLE_LINK,
  title: ARTICLE_TITLE,
  text: ARTICLE_TEXT,
  sentence: SENTENCE,
};

const SMOKE_TIMEOUT_MS = 240_000;

function cardTitle(page: Page, title: string): Locator {
  return page.locator(".ps-title").and(page.getByText(title, { exact: true }));
}

async function paste(page: Page, link: string): Promise<void> {
  await page.getByRole("textbox", { name: PASTE_LABEL }).fill(link);
  await page.getByRole("button", { name: ADD_LABEL }).click();
}

async function pasteXLink(page: Page): Promise<void> {
  const row = page.locator("article.it.it-link-only");

  await paste(page, X_LINK);
  await expect(row).toContainText(X_ROW);
  await page.reload();
  await expect(row).toContainText(X_ROW);
  await paste(page, X_LINK);
  await expect(
    cardTitle(page, CARD_TITLES.unchanged).or(cardTitle(page, CARD_TITLES.refreshed)),
  ).toBeVisible();
}

test("a new Instance is set up, signed out of and into again, keeps a pasted X link across a reload and calls it already saved when pasted again, keeps an earlier copy in the Reader through a failed Try again, marks an Item read and unread again with two presses of m, opens a saved page in the Reader, shows the presses a held restore refuses, imports a list of links once and sends no batch for a list another page imported since its check, and opens the Topic pages of a dotted name and of a name made only of dots, lists its Topics on the Index, lists the Digests it published on the Log, and shows no Related Items without a Provider", async ({
  page,
  browser,
}) => {
  test.setTimeout(SMOKE_TIMEOUT_MS);

  const expectNoCspViolations = await watchContext(page.context());

  await test.step("every answer tells search engines not to list the Instance, and the app page carries its security headers on / and on a deep address", () =>
    expectAnswerHeaders(page));
  await test.step("set up the owner with the setup code", () => setUp(page));
  await test.step("choose Grid and List while the library is empty, and see the empty library and the empty Index, Highlights, Proposals and Log pages keep the wordmark, the last button and one content line", () =>
    emptyLibraryLayout(page));
  await test.step("sign out and sign in again", () => signOutAndIn(page));
  await test.step("paste an X link, find its Link-only row after a reload, and paste it again to see an already-saved card", () =>
    pasteXLink(page));
  await test.step("save an X thread and read its Kept replies", () => readXThread(page));
  await test.step("press m twice while the list reloads slowly, and send read and then unread", () =>
    markReadTwice(page));
  await test.step("keep an earlier copy in the Reader through a failed Try again, ignore a second press while it reads, and close the Reader when the Item is gone", () =>
    retryStaleReader(page));
  await test.step("save a page through the API and read its text in the Reader", () =>
    readSavedPage(page, ARTICLE));
  await test.step("search for text no Item holds: the Reader pane shows no Item and the keys act on nothing, pasting a known link opens it, and clearing the search brings the same Item back at the same address", () =>
    noReaderWithoutMatches(page, ARTICLE));
  await test.step("open a card in Grid with Sheet: the card grows into the Reader, Escape and Back run it back into the same card, and reduced motion animates nothing", () =>
    readerMotion(page));
  await test.step("while a restore holds the library, a Note save, a Paste and the Reddit archive fill choice each say so, and the note, the link and the choice stay as they were", () =>
    refusedWhileRestoreHolds(page));
  await test.step("import a list of three links from the Instance menu and find its Items", () =>
    importList(page));
  await test.step("paste the same list after a reload and be told it was fully imported", () =>
    importListAgain(page));
  await test.step("press Start import on a second page whose list another page has imported since its check, and be told it was fully imported with no batch sent", () =>
    startStaleList(page));
  await test.step("open the Topic page from the Reader and reload it on its address", () =>
    openTopicPage(page, DOTTED_TOPIC, ARTICLE_TEXT));
  await test.step("open a Topic made only of dots, which needs the tilde address", () =>
    openTopicPage(page, DOTS_ONLY_TOPIC, ARTICLE_TEXT));
  await test.step("follow the masthead's Index link, see a Topic with its count, open its page from the row, and visit the Index signed out", () =>
    openIndex(page, browser, INDEXED_TOPIC, ARTICLE_TEXT));
  await test.step("follow the masthead's Log link, see ingest above topic, open the Item and the Topic page, reload, see a phone-width line wrap with two links at least 44px across and tall, open the Log and Item at their trailing-slash addresses, and delete the Item", () =>
    logFlow(page));
  await test.step("a Log whose clock steps back across midnight in Newfoundland shows one table body and one heading for each local date", () =>
    logDaysAcrossMidnight(page, browser));
  await test.step("a failed Load more on the Log keeps its rows and Try again reads the next page", () =>
    failedLoadMore(page));
  await test.step("the masthead names the Instance without its address and is the only banner, the Instance menu names the host and its five entries in order, Agent tokens and Backup open their Settings sections with the heading focused, the Layout toggle shows words on a wide window and icons with a tooltip on a phone that Escape hides from the toggle and from the search field, a larger browser font moves the pages into the menu instead of pushing the Instance button off screen, a menu left open closes when an Item covers the masthead, and a menu stays open while a page and the library list finish loading", () =>
    mastheadFlow(page));
  await screenSteps(page, browser);
  await test.step("a Pasted Item with a Digest and no Provider shows no Related Items section", () =>
    readerWithoutProvider(page, {
      topic: UNRELATED_TOPIC,
      markdown: ARTICLE_TEXT,
      sentence: SENTENCE,
    }));
  await test.step("the filter rail's Topic link is a 44px target on a phone", () =>
    phoneRailTarget(page, DOTTED_TOPIC));
  await test.step("the page reported no Content-Security-Policy violation and reports a probe", () =>
    expectNoCspViolations(page));
});
