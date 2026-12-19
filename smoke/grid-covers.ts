import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { DEFAULTS } from "../design/system/settings.ts";
import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { knownLook, LookValuesSchema } from "../src/core/contract/look-contract.ts";
import { searchText } from "../src/core/contract/search-terms.ts";
import { reddit } from "../tools/readme-images/seed-wire.ts";
import { NEWEST_LINE, QUOTE_COMMENT, expectHighlightLine } from "./grid-highlights.ts";
import { STATUS_POST } from "./reader-items.ts";
import { ownUrls, runOnDatabase, savedItem } from "./saved-item.ts";

const COMMENT = "A folded ribbon microphone needs a clean preamp with enough gain.";
const FIRST_COMMENT = { id: "c1", author: "ribbontech", body: COMMENT, score: 12 };
const README = "room-meter measures the room before you choose a microphone position.";
const REPOSITORY_PREFIX = "https://github.com/rehearsal-lab/";
const REPOSITORIES = ["room-meter", "room-notes"];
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

type GridSeed = Awaited<ReturnType<typeof seedGridCovers>>;

const card = (page: Page, id: number) => page.locator(`article.it[data-key="${String(id)}"]`);

export async function checkReadingTime(
  page: Page,
  items: Readonly<{ illustrated: number; unknown: number; rtl: number; thread: number }>,
): Promise<void> {
  const long = card(page, items.illustrated).locator(".it-byline");
  await expect(long.getByText("1 min read", { exact: true })).toBeVisible();
  expect(await long.evaluate((line) => line.scrollWidth <= line.clientWidth)).toBe(true);
  const rtl = card(page, items.rtl).locator(".it-byline");
  await expect(rtl.locator("bdi")).toHaveCSS("direction", "rtl");
  await expect(rtl.getByText("1 min read", { exact: true })).toBeVisible();
  const unknown = card(page, items.unknown).locator(".it-byline");
  await expect(unknown.locator(":scope > *")).toHaveCount(1);
  await expect(unknown.locator("time:only-child")).toBeVisible();
  await expect(card(page, items.thread).locator(".it-byline")).not.toContainText("min read");
  await expect(card(page, items.thread).locator(".it-src")).toContainText("2 comments · 1 kept");
  await expect(card(page, items.thread).locator(".it-share")).toHaveCSS("--kept", "0.5");
}

export async function checkListedHeadings(page: Page, seeded: GridSeed): Promise<void> {
  await expect(
    card(page, seeded.thread).getByRole("heading", { name: "Recording a quiet ensemble" }),
  ).toBeVisible();
  await expect(
    card(page, seeded.pending).getByRole("heading", { name: "At the mixing desk" }),
  ).toBeVisible();
}

export async function checkListedDigest(
  page: Page,
  showSummary: boolean,
  seeded: GridSeed,
): Promise<void> {
  const thread = card(page, seeded.thread);
  const pending = card(page, seeded.pending);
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
  const kept = {
    ...knownLook(DEFAULTS),
    ...LookValuesSchema.parse(await (await page.request.get("/api/settings/look")).json()),
  };

  return async () => {
    const restored = await page.request.patch("/api/settings/look", { data: kept });

    expect(restored.status(), "the Instance Look put back").toBe(204);
    expect(await (await page.request.get("/api/settings/look")).json()).toEqual(kept);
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
  const urls = REPOSITORIES.map((name) => `${REPOSITORY_PREFIX}${name}`);
  ownUrls(page.request, urls);
  await runOnDatabase(
    REPOSITORIES.map((name, at) => {
      const url = urls[at];
      const opening =
        at === 0
          ? README
          : "<!-- internal -->\n\n![](https://example.com/cover.jpg)\n\n[Read](https://example.com/manual) " +
            "🎵".repeat(680);
      const language = at === 0 ? "'Rust'" : "null";
      return `insert into items (source,kind,normalized_url,original_url,saved_at,title,post_text,fetch_result) values ('github','github-repo','${url}','${url}',${String(now)},'${name}','${opening}','ok');
        insert into search_parts (item_id,kind,body,folded) select id,'post-text',post_text,'${searchText(opening)}' from items where normalized_url='${url}';
        insert into github_repos (item_id,description,stars,topics,language) select id,'${DESCRIPTION}',17,'[]',${language} from items where normalized_url='${url}';`;
    }).join("\n"),
  );

  return { thread, pending, post, urls };
}

type Covers = Readonly<{
  pending: { id: number; host: string; pathname: string };
  thread: number;
  post: number;
  repos: Array<{ id: number; title: string; language: string | null; expected: string }>;
}>;

export async function expectCoverContract(page: Page, seeded: GridSeed): Promise<Covers> {
  const { items } = ItemListResponseSchema.parse(
    await (await page.request.get("/api/items")).json(),
  );
  const thread = items.find((item) => item.id === seeded.thread);
  const pending = items.find((item) => item.id === seeded.pending);
  const post = items.find((item) => item.id === seeded.post);
  if (!pending) throw new Error("Missing unpublished thread");
  if (!thread || !post) throw new Error("Missing thread cover");
  expect(pending.commentCount).toMatchObject({ filter: "unfiltered", shown: 1 });
  expect(pending).toMatchObject({ firstKept: null, highlightLine: null, tags: [], summary: null });
  expect(thread.highlightLine).toBe(NEWEST_LINE);
  expect(thread.tags).toEqual(["recording", "audio"]);
  expect(thread.summary).toBe(SUMMARY);
  await Promise.all(
    ["", "/status"].map(async (suffix) => {
      const response = await page.request.get(`/api/items/${String(thread.id)}${suffix}`);
      expect(response.ok()).toBe(true);
      const body: unknown = await response.json();
      expect(body).toHaveProperty("item.id", thread.id);
      if (suffix === "/status") {
        expect(body).toHaveProperty("item.tags", ["recording", "audio"]);
        expect(body).toHaveProperty("item.summary", SUMMARY);
        expect(body).toHaveProperty("item.highlightLine", NEWEST_LINE);
        return;
      }
      expect(body).not.toHaveProperty("item.tags");
      expect(body).not.toHaveProperty("item.summary");
      expect(body).not.toHaveProperty("item.highlightLine");
    }),
  );
  expect(thread.firstKept).toEqual({ author: "ribbontech", text: COMMENT });
  expect(post.excerpt).toContain(STATUS_POST.post.text);
  const repos = items.filter((item) => seeded.urls.includes(item.originalUrl));
  expect(repos).toHaveLength(2);
  const link = new URL(pending.normalizedUrl);

  return {
    pending: { id: pending.id, host: link.host, pathname: link.pathname },
    thread: thread.id,
    post: post.id,
    repos: repos.map((repo) => {
      const language = repo.title === "room-meter" ? "Rust" : null;
      const expected = language === null ? "Read " + "🎵".repeat(635) : README;
      expect(repo.language).toBe(language);
      expect(repo.description).toBe(DESCRIPTION);
      expect(repo.excerpt).toBe(expected);

      return { id: repo.id, title: repo.title ?? "", language, expected };
    }),
  };
}

export async function checkGridCovers(page: Page, failed: number, covers: Covers): Promise<void> {
  await expect(card(page, failed).locator(".cover-link")).toHaveText(
    "rehearsal-notes.invalid/session",
  );
  await expect(card(page, covers.pending.id).locator(".cover-link p")).toHaveText([
    covers.pending.host,
    covers.pending.pathname,
  ]);
  await expect(card(page, covers.thread).locator(".cover-lines")).toContainText(COMMENT);
  await expect(card(page, covers.post).locator(".cover-lines")).toContainText(
    STATUS_POST.post.text,
  );
  await Promise.all(
    covers.repos.map(async ({ id, title, language, expected }) => {
      await expect(card(page, id).locator(".it-src span")).toHaveText(
        language === null ? ["GitHub"] : ["GitHub", language],
      );
      await expect(card(page, id).locator(".it-byline")).toContainText(`rehearsal-lab/${title}`);
      await expect(card(page, id).locator(".cover-lines p")).toHaveText([DESCRIPTION, expected]);
    }),
  );
}
