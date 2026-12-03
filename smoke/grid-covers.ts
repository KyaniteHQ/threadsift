import { expect, type Page } from "@playwright/test";

import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { reddit } from "../tools/readme-images/seed-wire.ts";
import { STATUS_POST, STATUS_TITLE } from "./reader-items.ts";
import { runOnDatabase, savedItem } from "./saved-item.ts";

const COMMENT = "A folded ribbon microphone needs a clean preamp with enough gain.";
const README = "Measure the room before choosing the microphone position.";
const DESCRIPTION = "Tools for recording a rehearsal.";

export async function seedGridCovers(page: Page): Promise<void> {
  const title = "Recording a quiet ensemble";
  const comment = { id: "c1", author: "ribbontech", body: COMMENT, score: 12 };

  await savedItem(page.request, {
    url: "https://www.reddit.com/r/recording/comments/q5/",
    content: reddit({
      id: "q5",
      subreddit: "recording",
      title,
      author: "roomtech",
      text: "",
      total: 1,
      comments: [comment],
    }),
    digest: {
      title,
      topic: "Recording",
      tags: ["audio"],
      summary: COMMENT,
      keyPoints: [COMMENT],
      keptComments: [comment.id],
    },
  });
  const now = Date.now();
  await runOnDatabase(
    ["room-meter", "room-notes"]
      .map((name, at) => {
        const url = `https://github.com/rehearsal-lab/${name}`;
        const language = at === 0 ? "'Rust'" : "null";
        return `insert into items (source,kind,normalized_url,original_url,saved_at,title,post_text,fetch_result) values ('github','github-repo','${url}','${url}',${String(now)},'${name}','${README}','ok');
        insert into github_repos (item_id,description,stars,topics,language) select id,'${DESCRIPTION}',17,'[]',${language} from items where normalized_url='${url}';`;
      })
      .join("\n"),
  );
}

export async function checkGridCovers(page: Page, failed: number): Promise<void> {
  const { items } = ItemListResponseSchema.parse(
    await (await page.request.get("/api/items")).json(),
  );
  const card = (id: number) => page.locator(`article.it[data-key="${String(id)}"]`);
  await expect(card(failed).locator(".cover-link")).toHaveText("rehearsal-notes.invalid/session");
  const thread = items.find((item) => item.community === "recording");
  const post = items.find((item) => item.digestTitle === STATUS_TITLE);
  if (!thread || !post) throw new Error("Missing thread cover");
  expect(thread.firstKept).toEqual({ author: "ribbontech", text: COMMENT });
  await expect(card(thread.id).locator(".cover-lines")).toContainText(COMMENT);
  expect(post.excerpt).toContain(STATUS_POST.post.text);
  await expect(card(post.id).locator(".cover-lines")).toContainText(STATUS_POST.post.text);
  const repos = items.filter((item) =>
    item.originalUrl.startsWith("https://github.com/rehearsal-lab/"),
  );
  expect(repos).toHaveLength(2);
  await Promise.all(
    repos.map(async (repo) => {
      const language = repo.title === "room-meter" ? "Rust" : null;
      expect(repo.language).toBe(language);
      expect(repo.description).toBe(DESCRIPTION);
      expect(repo.excerpt).toBe(README);
      await expect(card(repo.id).locator(".it-src span")).toHaveText(
        language === null ? ["GitHub"] : ["GitHub", language],
      );
      await expect(card(repo.id).locator(".it-byline")).toContainText(
        `rehearsal-lab/${repo.title ?? ""}`,
      );
      await expect(card(repo.id).locator(".cover-lines p")).toHaveText([DESCRIPTION, README]);
    }),
  );
}
