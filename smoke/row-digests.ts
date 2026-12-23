import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { DEFAULTS } from "../design/system/settings.ts";
import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { knownLook, LookValuesSchema } from "../src/core/contract/look-contract.ts";
import { searchText } from "../src/core/contract/search-terms.ts";
import { reddit } from "../tools/readme-images/seed-wire.ts";
import { rowOf } from "./address-items.ts";
import { STATUS_POST } from "./reader-items.ts";
import { NEWEST_LINE, QUOTE_COMMENT, expectHighlightLine } from "./row-highlights.ts";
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

type RowSeed = Awaited<ReturnType<typeof seedRows>>;

export async function checkBylines(
  page: Page,
  items: Readonly<{ illustrated: number; unknown: number; rtl: number; thread: number }>,
): Promise<void> {
  const long = rowOf(page, items.illustrated).locator(".it-byline");
  expect(await long.evaluate((line) => line.scrollWidth <= line.clientWidth)).toBe(true);
  const rtl = rowOf(page, items.rtl).locator(".it-byline");
  await expect(rtl.locator("bdi")).toHaveCSS("direction", "rtl");
  const unknown = rowOf(page, items.unknown).locator(".it-byline");
  await expect(unknown.locator(":scope > *")).toHaveCount(1);
  await expect(unknown.locator("time:only-child")).toBeVisible();
  await expect(rowOf(page, items.thread).locator(".it-src")).toContainText("2 comments · 1 kept");
}

export async function checkListedHeadings(page: Page, seeded: RowSeed): Promise<void> {
  await expect(
    rowOf(page, seeded.thread).getByRole("heading", { name: "Recording a quiet ensemble" }),
  ).toBeVisible();
  await expect(
    rowOf(page, seeded.pending).getByRole("heading", { name: "At the mixing desk" }),
  ).toBeVisible();
}

export async function checkListedDigest(page: Page, seeded: RowSeed): Promise<void> {
  const thread = rowOf(page, seeded.thread);
  const pending = rowOf(page, seeded.pending);
  await expectHighlightLine(thread, page.viewportSize()?.width === 360);
  await expect(pending.locator(".it-highlight")).toHaveCount(0);
  const tags = thread.getByRole("list", { name: "Tags" });
  await expect(tags).toBeVisible();
  await expect(tags.getByRole("listitem")).toHaveText(["recording", "audio"]);
  await expect(pending).toBeVisible();
  await expect(pending.getByRole("list", { name: "Tags" })).toHaveCount(0);
  await expect(page.getByText(SUMMARY)).toHaveCount(0);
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

export async function seedRows(page: Page) {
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

export async function expectListContract(page: Page, seeded: RowSeed): Promise<void> {
  const { items } = ItemListResponseSchema.parse(
    await (await page.request.get("/api/items")).json(),
  );
  const thread = items.find((item) => item.id === seeded.thread);
  const pending = items.find((item) => item.id === seeded.pending);
  const post = items.find((item) => item.id === seeded.post);
  if (!pending) throw new Error("Missing unpublished thread");
  if (!thread || !post) throw new Error("Missing thread or post");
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

  repos.forEach((repo) => {
    const language = repo.title === "room-meter" ? "Rust" : null;

    expect(repo.language).toBe(language);
    expect(repo.description).toBe(DESCRIPTION);
    expect(repo.excerpt).toBe(language === null ? "Read " + "🎵".repeat(635) : README);
  });
}

export async function checkRepositories(page: Page): Promise<void> {
  const facts = (name: string) =>
    page
      .locator("article.it")
      .filter({ hasText: `rehearsal-lab/${name}` })
      .locator(".it-src span");

  await expect(facts("room-meter")).toHaveText(["GitHub", "Rust"]);
  await expect(facts("room-notes")).toHaveText(["GitHub"]);
}
