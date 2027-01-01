import { expect, test } from "@playwright/test";
import { z } from "zod";

import { setUp, signOutAndIn } from "./access-flow.ts";
import { deleteWithUndo } from "./delete-flow.ts";
import { diagramsStayClosed } from "./diagram-flow.ts";
import { expectAnswerHeaders, watchContext } from "./document-checks.ts";
import { pasteManyLinks } from "./many-links-flow.ts";
import { passkeyOnThisDevice } from "./passkey-flow.ts";
import { everyPage } from "./places-flow.ts";
import { readXThread } from "./reader-flows.ts";
import { exportDeleteRestore } from "./restore-flow.ts";
import {
  keptNoteAndHighlight,
  pasteXLink,
  openedItem,
  searchFindsNote,
} from "./saved-page-flow.ts";

const RESTORE_URL = z.url().parse(process.env["THREADSIFT_SMOKE_RESTORE_URL"]);

const SECOND_START_MS = 120_000;

test("first run and daily use: set up, sign out and in, save and read, keep a Note and a Highlight, search, paste a list of links, delete and open every page", async ({
  page,
}) => {
  const expectNoCspViolations = await watchContext(page.context());

  await test.step("every answer tells search engines not to list the Instance, and the app page carries its security headers", () =>
    expectAnswerHeaders(page));
  const key = await test.step("set up the owner with the setup code", () => setUp(page));
  await test.step("sign out, find the old session refused, and sign in again", () =>
    signOutAndIn(page, key));
  await test.step("add a passkey, sign in with it, and remove it", () =>
    passkeyOnThisDevice(page, key));
  await test.step("paste an X link, find it after a reload, and paste it again", () =>
    pasteXLink(page));
  await test.step("save an X thread and read its Kept replies", () => readXThread(page));
  const kept =
    await test.step("read a saved page, save its Note twice, keep two Highlights and remove one", () =>
      keptNoteAndHighlight(page));
  await test.step("find the Note by one of its words", () => searchFindsNote(page));
  await test.step("paste a list of links", () => pasteManyLinks(page));
  await test.step("delete an Item, undo, and delete it again", () => deleteWithUndo(page));
  await test.step("open every page from the menu", () => everyPage(page, kept));
  await test.step("the pages reported no Content-Security-Policy violation", () =>
    expectNoCspViolations(page));
});

test.describe("a second Instance", () => {
  test.use({ baseURL: RESTORE_URL });

  test.beforeAll(
    "wait for the second Instance, which starts beside the first",
    async ({ request }) => {
      const status = () =>
        request.get("/api/session").then(
          (answer) => answer.status(),
          () => null,
        );

      await expect.poll(status, { timeout: SECOND_START_MS }).toBe(200);
    },
  );

  test("export, delete and restore: every saved Item and a Highlight come back, a tab that read the earlier library is refused, and an opened Item leaves the Items to read", async ({
    page,
  }) => {
    const expectNoCspViolations = await watchContext(page.context());

    await test.step("set up the owner with the setup code", () => setUp(page));
    await exportDeleteRestore(page);
    await test.step("open a new Item, and find it opened in both views", () => openedItem(page));
    await test.step("draw the diagrams of a post in frames that reach nothing", () =>
      diagramsStayClosed(page));
    await test.step("the pages reported no Content-Security-Policy violation", () =>
      expectNoCspViolations(page));
  });
});
