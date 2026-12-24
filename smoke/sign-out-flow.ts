import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

import { NOTE_TITLE } from "../src/core/contract/reader-text.ts";
import { SETTINGS } from "../web/src/access-text.ts";
import { lossText } from "../web/src/sign-out-ask.ts";
import { libraryHeading, signIn, submitOwnerKey } from "./access-flow.ts";
import { backControl, rowOf } from "./address-items.ts";
import type { AddressItems } from "./address-items.ts";
import { heldAnswer } from "./held-reads.ts";
import { failed, noteOf, openedFromItsRow, saveButton, storedNote } from "./note-saves-flow.ts";
import { afterTwoFrames, noteField } from "./reader-side-items.ts";
import { menuEntry, openOwnerMenu } from "./screen-checks.ts";

const SIGN_IN_TITLE = "Sign in to Threadsift";

const LIBRARY_LOCK = "threadsift.database";

const DRAFTS = "threadsift.note-draft.";

const DRAFT = "A draft typed after the new sign-in";

const ANOTHER_PAGE_DRAFT = "A Note begun in another page";

const UNANSWERED = "A Note whose save was never answered";

const drafts = (page: Page): Promise<ReadonlyArray<string>> =>
  page.evaluate(
    (prefix) =>
      Object.entries(sessionStorage)
        .filter(([key]) => key.startsWith(prefix))
        .map(([, text]) => String(text)),
    DRAFTS,
  );

export async function signOutAnsweredAfterASignIn(
  page: Page,
  { first }: AddressItems,
  key: string,
): Promise<void> {
  const signOut = heldAnswer("POST");
  const address = new RegExp(`/items/${String(first)}$`, "u");
  const note = page.getByRole("textbox", { name: NOTE_TITLE, exact: true });

  await page.route("**/api/logout", signOut.hold);
  await page.goto("/?view=all");
  await openOwnerMenu(page);
  await menuEntry(page, SETTINGS.signOut).click();
  await signOut.reached;
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page).toHaveTitle(SIGN_IN_TITLE);
  await signIn(page, key);
  await rowOf(page, first).getByRole("link").first().click();
  await note.fill(DRAFT);
  await expect.poll(() => drafts(page)).toEqual([expect.stringContaining(DRAFT)]);
  await signOut.release();
  await afterTwoFrames(page);
  await expect(page).toHaveURL(address);
  await expect(note).toHaveValue(DRAFT);
  expect(await drafts(page)).toEqual([expect.stringContaining(DRAFT)]);
  await page.unroute("**/api/logout");
}

async function askedBeforeSigningOut(page: Page, text: string): Promise<void> {
  await openOwnerMenu(page);
  await menuEntry(page, SETTINGS.signOut).click();
  await expect(page.getByRole("menu").getByText(text, { exact: true })).toBeVisible();
}

function unsavedLocks(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const { held = [] } = await navigator.locks.query();

    return held.filter(({ name }) => name?.startsWith("threadsift.unsaved.") === true).length;
  });
}

async function noteBegunInAnotherPage(page: Page, item: number): Promise<Page> {
  const another = await page.context().newPage();

  await another.goto(`/items/${String(item)}`);
  await noteField(another).fill(ANOTHER_PAGE_DRAFT);
  await expect.poll(() => unsavedLocks(page)).toBe(2);

  return another;
}

export async function cleanupHeldPastASignIn(
  page: Page,
  { second }: AddressItems,
  key: string,
): Promise<void> {
  const another = await noteBegunInAnotherPage(page, second);
  const other = await page.context().newPage();

  await other.goto("/api/session");
  await other.evaluate(
    (name) =>
      new Promise<void>((held) => {
        void navigator.locks.request(name, () => {
          held();

          return Promise.withResolvers<void>().promise;
        });
      }),
    LIBRARY_LOCK,
  );
  await backControl(page).click();
  await askedBeforeSigningOut(page, lossText(2));
  await menuEntry(page, SETTINGS.cancel).click();
  await expect(menuEntry(page, SETTINGS.signOut)).toBeFocused();
  await another.close();
  await expect.poll(() => unsavedLocks(page)).toBe(1);
  await menuEntry(page, SETTINGS.signOut).click();
  await expect(page.getByRole("menu").getByText(lossText(1), { exact: true })).toBeVisible();
  await menuEntry(page, SETTINGS.signOut).click();
  await expect(page).toHaveTitle(SIGN_IN_TITLE);
  expect(await drafts(page)).toHaveLength(1);

  const read = page.waitForResponse((answer) => answer.url().endsWith("/api/session"));

  await submitOwnerKey(page, key);
  await read;
  await other.close();
  await expect(libraryHeading(page)).toBeVisible();
  expect(await drafts(page)).toEqual([expect.stringContaining(DRAFT)]);
}

export async function unansweredSaveAfterASignOutElsewhere(
  page: Page,
  { first }: AddressItems,
  key: string,
): Promise<void> {
  const writes = noteOf(first);
  const other = await page.context().newPage();

  await page.goto("/?view=all");
  await openedFromItsRow(page, first);
  await page.route(writes, (route) => route.abort());
  await noteField(page).fill(UNANSWERED);
  await saveButton(page).click();
  await expect(failed(page)).toBeVisible();
  await page.unroute(writes);
  await backControl(page).click();
  await expect.poll(() => drafts(page)).toEqual([expect.stringContaining(UNANSWERED)]);
  await other.goto("/");
  await askedBeforeSigningOut(other, lossText(1));
  await menuEntry(other, SETTINGS.signOut).click();
  await expect(other).toHaveTitle(SIGN_IN_TITLE);
  await signIn(other, key);
  await other.close();
  expect(await drafts(page)).toEqual([]);
  await openedFromItsRow(page, first);
  await expect(noteField(page)).toHaveValue((await storedNote(page, first)) ?? "");
  await expect(saveButton(page)).toHaveCount(0);
}
