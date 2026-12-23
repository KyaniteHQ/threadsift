import { setUp, signOutAndIn } from "./access-flow.ts";
import { expectAnswerHeaders, watchContext } from "./document-checks.ts";
import { libraryScenario } from "./library-steps.ts";
import { listRows } from "./list-rows.ts";
import { startScenario, storeOwnerKey, test } from "./owner-session.ts";
import { readerScenario, refusedWhileRestoreHolds } from "./reader-flows.ts";
import { readerFreshness } from "./reader-freshness-flow.ts";
import { staleTabAfterRestore } from "./restore-flow.ts";
import { pasteXLink } from "./saved-page-flow.ts";
import { addressSteps, emptyScreenSteps } from "./screen-steps.ts";

const CSP_STEP = "the page reported no Content-Security-Policy violation and reports a probe";

test("a new Instance is set up, signed out of and into again, refuses a Note save from a tab that read the library a restore replaced, and keeps a pasted X link across a reload and calls it already saved when pasted again", async ({
  page,
  browser,
}) => {
  const expectNoCspViolations = await watchContext(page.context());

  await test.step("every answer tells search engines not to list the Instance, and the app page carries its security headers on / and on a deep address", () =>
    expectAnswerHeaders(page));
  const key = await test.step("set up the owner with the setup code", () => setUp(page));
  await storeOwnerKey(key);
  await emptyScreenSteps(page, browser);
  await test.step("sign out and sign in again", () => signOutAndIn(page, key));
  await test.step("export an Item with a Note, open it, delete it and restore the export in another tab: a Note save from the open tab answers 412, keeps the typed text, offers no Save and no conflict choice, and leaves the restored Note as it was, while the tab that ran the restore saves the Note without a reload", () =>
    staleTabAfterRestore(page));
  await test.step("paste an X link, find its Link-only row after a reload, and paste it again to see an already-saved card", () =>
    pasteXLink(page));
  await test.step(CSP_STEP, () => expectNoCspViolations(page));
});

test("the Reader opens an X thread with its Kept replies, keeps an earlier copy through a failed Try again, opens a saved page, opens a pasted Item outside the search, grows from its row, and shows no Related Items without a Provider", async ({
  page,
}) => {
  const expectNoCspViolations = await startScenario(page);

  await readerScenario(page);
  await test.step("the open Reader shows a Related Item picked while it is open, with one read that no later poll or Highlight edit cuts short, and closes when another tab deletes its Item, when the page is shown again and on a list reload", () =>
    readerFreshness(page));
  await test.step(CSP_STEP, () => expectNoCspViolations(page));
});

test("while a restore holds the library, a Note save, a Paste and the Reddit archive fill choice each say so, and the note, the link and the choice stay as they were", async ({
  page,
}) => {
  const expectNoCspViolations = await startScenario(page);

  await test.step("hold the library with a restore and press a Note save, a Paste and the Reddit archive fill choice", () =>
    refusedWhileRestoreHolds(page));
  await test.step(CSP_STEP, () => expectNoCspViolations(page));
});

test("the list rows show the stored picture with Card images On and request none with Off, in one column beside the filters also in a browser that kept the Grid layout, and an article's Reader shows its first picture once", async ({
  page,
}) => {
  const expectNoCspViolations = await startScenario(page);

  await test.step("the rows request the stored picture with Card images On and none with Off, keep one column in a browser that kept the Grid layout, and show their title, Topic, Highlight line and origin at 1680px and, in every Style, at 360px", () =>
    listRows(page));
  await test.step(CSP_STEP, () => expectNoCspViolations(page));
});

test("a list of links is imported once, the Topic pages, Index and Log list what the Digests published, the masthead and the screens keep their layout, and the Topic page link in the filter dialog is a 44px target on a phone", async ({
  page,
  browser,
}) => {
  const expectNoCspViolations = await startScenario(page);

  await libraryScenario(page, browser);
  await test.step(CSP_STEP, () => expectNoCspViolations(page));
});

test("the back control leads to the page where the reading started, a share waits on its own history entry, and an answer that arrives after the owner moved on or signed in again changes no address and removes no draft, the shelf holds what to read next, and a delete waits for its Undo", async ({
  page,
}) => {
  const expectNoCspViolations = await startScenario(page);

  await addressSteps(page);
  await test.step(CSP_STEP, () => expectNoCspViolations(page));
});
