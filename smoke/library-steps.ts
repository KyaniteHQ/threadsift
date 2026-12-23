import { test } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";

import { mastheadFlow } from "./access-flow.ts";
import { checkGuardedDelete } from "./guarded-delete-flow.ts";
import { importList, importListAgain, startStaleList } from "./import-flow.ts";
import { openIndex, openTopicPage, phoneRailTarget } from "./index-flow.ts";
import type { TopicCase } from "./index-flow.ts";
import { failedLoadMore, logDaysAcrossMidnight, logFlow } from "./log-flow.ts";
import { checkOlderItem } from "./older-item-flow.ts";
import { ARTICLE_TEXT } from "./reader-items.ts";
import { screenSteps } from "./screen-steps.ts";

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

const INDEXED_TOPIC: TopicCase = {
  link: "https://example.com/guides/indexing",
  name: "Indexing",
  itemTitle: "One item on the Index",
  summary: "The Index lists every Topic.",
  address: /\/topics\/indexing$/u,
};

export async function libraryScenario(page: Page, browser: Browser): Promise<void> {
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
  await test.step("the filter rail's Topic link is a 44px target on a phone", () =>
    phoneRailTarget(page, DOTTED_TOPIC));
  await test.step("a press on Another shows another older Item, and a repeat of it changes nothing", () =>
    checkOlderItem(page.request));
  await test.step("a guarded delete refuses a changed Item, a passed deadline and one too far ahead, then deletes the Item once and answers a repeat as gone", () =>
    checkGuardedDelete(page.request));
}
