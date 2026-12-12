import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { LookValuesSchema } from "../src/core/contract/look-contract.ts";
import { reddit } from "../tools/readme-images/seed-wire.ts";
import { NEWEST_LINE, QUOTE_COMMENT, expectHighlightLine } from "./grid-highlights.ts";
import { STATUS_POST } from "./reader-items.ts";
import { ownItem, runOnDatabase, savedItem } from "./saved-item.ts";

const COMMENT = "A folded ribbon microphone needs a clean preamp with enough gain.";
const FIRST_COMMENT = { id: "c1", author: "ribbontech", body: COMMENT, score: 12 };
const README = "room-meter measures the room before you choose a microphone position.";
const REPOSITORY_PREFIX = "https://github.com/rehearsal-lab/";
const DESCRIPTION = "Tools for recording a rehearsal.";

const SUMMARY =
  "Compare how the room sounds from two microphone positions. Record the same quiet passage from each position, then listen for the balance of strings and the length of the room reflections before choosing where to put the stand. Listen again from the back wall to hear which placement keeps the quietest instruments clear all the way through the last phrase.";

export async function expectTwoLines(text: Locator): Promise<void> {
  const lines = await text.evaluate((node) => ({
    visible: Math.round(
      node.clientHeight / Number(getComputedStyle(node).lineHeight.replace("px", "")),
    ),
    clipped: node.scrollHeight > node.clientHeight,
  }));
  expect(lines).toEqual({ visible: 2, clipped: true });
}

export async function checkReadingTime(
  page: Page,
  items: Readonly<{ illustrated: number; unknown: number; rtl: number; thread: number }>,
): Promise<void> {
  const card = (id: number) => page.locator(`article.it[data-key="${String(id)}"]`);
  const long = card(items.illustrated).locator(".it-byline");
  await expect(long.getByText("1 min read", { exact: true })).toBeVisible();
  expect(await long.evaluate((line) => line.scrollWidth <= line.clientWidth)).toBe(true);
  const rtl = card(items.rtl).locator(".it-byline");
  await expect(rtl.locator("bdi")).toHaveCSS("direction", "rtl");
  await expect(rtl.getByText("1 min read", { exact: true })).toBeVisible();
  const unknown = card(items.unknown).locator(".it-byline");
  await expect(unknown.locator(":scope > *")).toHaveCount(1);
  await expect(unknown.locator("time:only-child")).toBeVisible();
  await expect(card(items.thread).locator(".it-byline")).not.toContainText("min read");
  await expect(card(items.thread).locator(".it-src")).toContainText("2 comments · 1 kept");
  await expect(card(items.thread).locator(".it-share")).toHaveCSS("--kept", "0.5");
}

export async function checkListedDigest(page: Page, showSummary: boolean): Promise<void> {
  const thread = page
    .locator("article.it")
    .filter({ has: page.getByRole("heading", { name: "Recording a quiet ensemble" }) });
  const pending = page
    .locator("article.it")
    .filter({ has: page.getByRole("heading", { name: "At the mixing desk" }) });
  await expectHighlightLine(thread, page.viewportSize()?.width === 360);
  await expect(pending.locator(".it-highlight")).toHaveCount(0);
  const tags = thread.getByRole("list", { name: "Tags" });
  await expect(tags).toBeVisible();
  await expect(tags.getByRole("listitem")).toHaveText(["recording", "audio"]);
  await expect(pending).toBeVisible();
  await expect(pending.getByRole("list", { name: "Tags" })).toHaveCount(0);
  await expect(pending.locator(".it-summary")).toHaveCount(0);
  const summary = thread.locator(".it-summary");
  if (showSummary) {
    await expect(summary).toHaveText(SUMMARY);
    await expectTwoLines(summary);
  } else {
    await expect(summary).toHaveCount(0);
  }
}

const STATUS_ITEM = {
  url: "https://x.com/i/status/3000000000000000052",
  content: JSON.stringify({
    ...STATUS_POST,
    post: { ...STATUS_POST.post, id: "3000000000000000052" },
  }),
  digest: {
    title: "A status post about the recording room",
    topic: "Recording",
    tags: ["recording"],
    summary: "A short post names the question the recording room still has to answer.",
    keyPoints: ["The post keeps its own text on the card"],
  },
};

function recordingThread(keptComments: Array<string>) {
  const title = "Recording a quiet ensemble";

  return {
    url: "https://www.reddit.com/r/recording/comments/q5/",
    content: reddit({
      id: "q5",
      subreddit: "recording",
      title,
      author: "roomtech",
      text: "",
      total: 2,
      comments: [FIRST_COMMENT, { id: "c2", author: "mixtech", body: QUOTE_COMMENT, score: 9 }],
    }),
    digest: {
      title,
      topic: "Recording",
      tags: ["recording", "audio"],
      summary: SUMMARY,
      keyPoints: [COMMENT],
      keptComments,
    },
  };
}

export async function keepFirstComment(page: Page) {
  const updated = await page.request.post("/api/items", { data: recordingThread(["c1"]) });
  expect(updated.status()).toBe(200);
}

export async function keepInstanceLook(page: Page): Promise<() => Promise<void>> {
  const look = LookValuesSchema.parse(await (await page.request.get("/api/settings/look")).json());

  return async () => {
    const restored = await page.request.patch("/api/settings/look", { data: look });

    expect(restored.status(), "the Instance Look put back").toBe(204);
  };
}

export async function seedGridCovers(page: Page) {
  const post = await savedItem(page.request, STATUS_ITEM);
  const thread = await savedItem(page.request, recordingThread(["c1", "c2"]));
  const pending = await savedItem(page.request, {
    url: "https://www.reddit.com/r/recording/comments/q6/",
    content: reddit({
      id: "q6",
      subreddit: "recording",
      title: "At the mixing desk",
      author: "roomtech",
      text: "",
      total: 1,
      comments: [FIRST_COMMENT],
    }),
  });
  const now = Date.now();
  await runOnDatabase(
    ["room-meter", "room-notes"]
      .map((name, at) => {
        const url = `${REPOSITORY_PREFIX}${name}`;
        const opening =
          at === 0
            ? README
            : "<!-- internal -->\n\n![](https://example.com/cover.jpg)\n\n[Read](https://example.com/manual) " +
              "🎵".repeat(680);
        const language = at === 0 ? "'Rust'" : "null";
        return `insert into items (source,kind,normalized_url,original_url,saved_at,title,post_text,fetch_result) values ('github','github-repo','${url}','${url}',${String(now)},'${name}','${opening}','ok');
        insert into search_parts (item_id,kind,body) select id,'post-text',post_text from items where normalized_url='${url}';
        insert into github_repos (item_id,description,stars,topics,language) select id,'${DESCRIPTION}',17,'[]',${language} from items where normalized_url='${url}';`;
      })
      .join("\n"),
  );
  const { items } = ItemListResponseSchema.parse(
    await (await page.request.get("/api/items")).json(),
  );
  const repos = items
    .filter(({ originalUrl }) => originalUrl.startsWith(REPOSITORY_PREFIX))
    .map(({ id }) => ownItem(page.request, id));

  return { thread, pending, post, repos };
}

export async function checkGridCovers(
  page: Page,
  { failed, ...seeded }: Readonly<{ failed: number } & Awaited<ReturnType<typeof seedGridCovers>>>,
): Promise<void> {
  const { items } = ItemListResponseSchema.parse(
    await (await page.request.get("/api/items")).json(),
  );
  const card = (id: number) => page.locator(`article.it[data-key="${String(id)}"]`);
  await expect(card(failed).locator(".cover-link")).toHaveText("rehearsal-notes.invalid/session");
  const thread = items.find((item) => item.id === seeded.thread);
  const pending = items.find((item) => item.id === seeded.pending);
  if (!pending) throw new Error("Missing unpublished thread");
  expect(pending.commentCount).toMatchObject({ filter: "unfiltered", shown: 1 });
  expect(pending).toMatchObject({ firstKept: null, highlightLine: null, tags: [], summary: null });
  const link = new URL(pending.normalizedUrl);
  await expect(card(pending.id).locator(".cover-link p")).toHaveText([link.host, link.pathname]);
  const post = items.find((item) => item.id === seeded.post);
  if (!thread || !post) throw new Error("Missing thread cover");
  expect(thread.highlightLine).toBe(NEWEST_LINE);
  expect(thread.tags).toEqual(["recording", "audio"]);
  expect(thread.summary).toBe(SUMMARY);
  await Promise.all(
    ["", "/status"].map(async (suffix) => {
      const response = await page.request.get(`/api/items/${String(thread.id)}${suffix}`);
      expect(response.ok()).toBe(true);
      const body: unknown = await response.json();
      expect(body).toHaveProperty("item.id", thread.id);
      expect(body).not.toHaveProperty("item.tags");
      expect(body).not.toHaveProperty("item.summary");
      expect(body).not.toHaveProperty("item.highlightLine");
    }),
  );
  expect(thread.firstKept).toEqual({ author: "ribbontech", text: COMMENT });
  await expect(card(thread.id).locator(".cover-lines")).toContainText(COMMENT);
  expect(post.excerpt).toContain(STATUS_POST.post.text);
  await expect(card(post.id).locator(".cover-lines")).toContainText(STATUS_POST.post.text);
  const repos = items.filter((item) => seeded.repos.includes(item.id));
  expect(repos).toHaveLength(2);
  await Promise.all(
    repos.map(async (repo) => {
      const language = repo.title === "room-meter" ? "Rust" : null;
      expect(repo.language).toBe(language);
      expect(repo.description).toBe(DESCRIPTION);
      const expected = language === null ? "Read " + "🎵".repeat(635) : README;
      expect(repo.excerpt).toBe(expected);
      await expect(card(repo.id).locator(".it-src span")).toHaveText(
        language === null ? ["GitHub"] : ["GitHub", language],
      );
      await expect(card(repo.id).locator(".it-byline")).toContainText(
        `rehearsal-lab/${repo.title ?? ""}`,
      );
      await expect(card(repo.id).locator(".cover-lines p")).toHaveText([DESCRIPTION, expected]);
    }),
  );
}
