import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { HIGHLIGHTS_PAGE } from "../web/src/highlights-page-text.ts";
import { FILTERS_BUTTON, FILTER_GROUPS, SEARCH_LABEL, SOURCE_LABELS } from "../web/src/text.ts";
import { ADDRESS_TAG, FIRST, NOTE_WORD, rows } from "./address-items.ts";

interface Listing {
  readonly path: string;
  readonly search: string;
  readonly label: string;
  readonly word: string;
  readonly entries: string;
}

const LIBRARY_LIST: Listing = {
  path: "/",
  search: "view=all&",
  label: SEARCH_LABEL,
  word: "starts",
  entries: "article.it",
};

const HIGHLIGHTS_LIST: Listing = {
  path: "/highlights",
  search: "",
  label: HIGHLIGHTS_PAGE.searchLabel,
  word: NOTE_WORD,
  entries: ".hp-entry",
};

const TOPIC = new URLSearchParams({ topic: FIRST.name.toLowerCase() }).toString();

const CHOSEN = `source=article&${TOPIC}&tag=${ADDRESS_TAG}`;

const PAUSE_ENDED_MS = 1000;

const historyLength = (page: Page): Promise<number> => page.evaluate(() => history.length);

function searchOn(page: Page, { path, label }: Listing) {
  const field = page.getByRole("searchbox", { name: label, exact: true });

  return {
    field,
    shows: async (search: string, text: string): Promise<void> => {
      await expect
        .poll(() => new URL(page.url()).pathname + new URL(page.url()).search)
        .toBe(path + search);
      await expect(field).toHaveValue(text);
    },
    chooseSource: () =>
      page
        .getByRole("group", { name: FILTER_GROUPS.source, exact: true })
        .getByRole("button", { name: SOURCE_LABELS.article })
        .click(),
  };
}

const openFilters = (page: Page) =>
  page.getByRole("button", { name: FILTERS_BUTTON, exact: true }).click();

async function filtersSurviveARefresh(page: Page, listing: Listing): Promise<void> {
  const { path, search, word, entries } = listing;
  const { field, shows } = searchOn(page, listing);

  await page.goto(`${path}?${search}${CHOSEN}`);
  await expect(page.locator(entries).first()).toBeVisible();

  const before = await historyLength(page);

  await field.pressSequentially(word);
  await shows(`?${search}q=${word}&${CHOSEN}`, word);
  await expect(page.locator(entries)).toHaveCount(1);
  expect(await historyLength(page), "typing adds no entry").toBe(before);

  await page.reload();
  await expect(page.locator(entries)).toHaveCount(1);
  await shows(`?${search}q=${word}&${CHOSEN}`, word);
}

async function pauseEndsAfterBack(page: Page, listing: Listing): Promise<void> {
  const { field, shows, chooseSource } = searchOn(page, listing);

  await page.goto(listing.path);
  await openFilters(page);
  await field.fill("red");
  await shows("?q=red", "red");
  await chooseSource();
  await shows("?q=red&source=article", "red");
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + PAUSE_ENDED_MS);
  await field.fill("redd");
  await page.evaluate(() => {
    history.back();
  });
  await expect(page).toHaveURL(/\?q=red$/u);
  await page.clock.runFor(PAUSE_ENDED_MS);
  await page.clock.resume();
  await shows("?q=red", "red");
}

async function choiceBeforeThePauseEnds(page: Page, listing: Listing): Promise<void> {
  const { field, shows, chooseSource } = searchOn(page, listing);

  await page.goto(listing.path);
  await openFilters(page);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + PAUSE_ENDED_MS);
  await field.fill("red");
  await chooseSource();
  await shows("?q=red&source=article", "red");
  await page.clock.resume();
  await page.goBack();
  await shows("", "");
}

async function filtersOf(page: Page, listing: Listing): Promise<void> {
  const { path } = listing;

  await test.step(`the Source, the Topic, the Tag, the search and on the Library the view of ${path} survive a refresh, and typing adds no history entry`, () =>
    filtersSurviveARefresh(page, listing));
  await test.step(`a search typed on ${path} just before Back changes neither the address nor the field`, () =>
    pauseEndsAfterBack(page, listing));
  await test.step(`a Source chosen on ${path} while the owner still types keeps the text, and Back leads to the empty search`, () =>
    choiceBeforeThePauseEnds(page, listing));
}

export async function filtersInTheAddress(page: Page): Promise<void> {
  await page.clock.install();
  await filtersOf(page, LIBRARY_LIST);
  await filtersOf(page, HIGHLIGHTS_LIST);
  await test.step("an unknown address with a Topic opens the Library with that Topic", async () => {
    await page.goto(`/no-such-page?${TOPIC}&view=all`);
    await expect(rows(page)).toHaveCount(2);
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(`/?view=all&${TOPIC}`);
  });
}
