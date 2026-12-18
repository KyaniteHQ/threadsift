import { expect, test } from "@playwright/test";
import type { APIRequestContext } from "@playwright/test";
import { z } from "zod";

import {
  AiSaveResponseSchema,
  VerifyResultSchema,
} from "../src/core/contract/ai-settings-contract.ts";
import { DigestSchema } from "../src/core/contract/digest-schema.ts";
import { ItemDetailResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { SETUP_CODE_MIN } from "../src/core/contract/setup-code.ts";
import {
  digestStates,
  digestedTopic,
  overviewText,
  pasteStep,
  readTopicPage,
  relatedOf,
} from "./live-reads.ts";
import { itemStatus, savedItem } from "./saved-item.ts";
import { savedXThreadThroughIntake, setUpLiveOwner } from "./x-live-flow.ts";
import type { LiveOwner } from "./x-live-flow.ts";

const SECOND_ARTICLE_LINK = "https://www.sqlite.org/about.html";

const STEP_WAIT_MS = 300_000;

const CLAUDE_MODEL = "claude-haiku-5-5";

const TARGET = z.enum(["worker", "container"]).parse(process.env["THREADSIFT_TARGET"]);

const SETUP_CODE = z.string().min(SETUP_CODE_MIN).parse(process.env["SETUP_CODE"]);

let owner: LiveOwner = { kind: "uninitialized", setupCode: SETUP_CODE };

const GITHUB_TOKEN = z.string().optional().parse(process.env["GITHUB_TOKEN"]);

type Digest = z.infer<typeof DigestSchema>;

const ARTICLE_DIGEST = DigestSchema.parse({
  title: "When to use SQLite",
  topic: "SQLite",
  tags: ["database", "embedded"],
  summary:
    "SQLite suits devices, websites and files that applications share.\nIt gives way to client-server databases under heavy concurrent writes.",
  keyPoints: ["Embedded devices and application files are a good fit"],
  keptComments: [],
});

const REPOSITORY_DIGEST = DigestSchema.parse({
  title: "Threadsift, a reading library",
  topic: "Reading tools",
  tags: ["library", "self-hosted"],
  summary:
    "Threadsift keeps the useful parts of saved links and grows a small wiki of the library.\nThe owner reads everything on one page.",
  keyPoints: ["One owner runs one Instance"],
  keptComments: [],
});

const ARTICLE = {
  label: "an article page",
  link: "https://www.sqlite.org/whentouse.html",
  digest: ARTICLE_DIGEST,
};

const REPOSITORY = {
  label: "a GitHub repo",
  link: "https://github.com/KyaniteHQ/threadsift",
  digest: REPOSITORY_DIGEST,
};

async function setUpOwner(request: APIRequestContext): Promise<void> {
  const key = await test.step("set up the owner", () => setUpLiveOwner(request, SETUP_CODE));
  owner = { kind: "created", key };

  await test.step("save the GitHub token so the anonymous rate limit does not apply", async () => {
    if (GITHUB_TOKEN === undefined || GITHUB_TOKEN === "") return;

    const saved = await request.put("/api/settings/github", { data: { token: GITHUB_TOKEN } });

    expect(await saved.json()).toEqual({ token: "saved", secretReady: true });
  });
}

async function expectCallerDigest(
  request: APIRequestContext,
  id: number,
  sent: Digest,
): Promise<void> {
  const answer = await request.get(`/api/items/${String(id)}`);
  const { item } = ItemDetailResponseSchema.parse(await answer.json());

  expect(
    { topic: item.digestTopic, digest: item.digest },
    "the caller-sent Digest published with its Topic and Tags",
  ).toEqual({
    topic: sent.topic,
    digest: { summary: sent.summary, keyPoints: sent.keyPoints, tags: sent.tags },
  });

  const page = await readTopicPage(request, sent.topic);
  expect(
    page.items.map((entry) => entry.id),
    `the Topic page of ${sent.topic} lists the Item`,
  ).toContain(id);
}

async function saveAndVerifyClaudeCode(request: APIRequestContext): Promise<void> {
  await test.step("save the Claude Code Provider", async () => {
    const saved = await request.put("/api/settings/ai", {
      data: { provider: "claude-code", choice: "custom", model: CLAUDE_MODEL },
    });

    expect(saved.status()).toBe(200);
    expect(AiSaveResponseSchema.parse(await saved.json())).toMatchObject({
      settings: { family: "cli", provider: "claude-code", choice: "custom", model: CLAUDE_MODEL },
    });
  });

  await test.step("Verify the Provider with one real Digest", async () => {
    const verified = await request.post("/api/settings/ai/verify", { data: {} });

    expect(VerifyResultSchema.parse(await verified.json())).toMatchObject({ kind: "done" });
  });
}

async function waitForWikiWork(
  request: APIRequestContext,
  ids: readonly [number, number],
): Promise<void> {
  const [first] = ids;

  await test.step("wait for one real Digest", async () => {
    await expect
      .poll(() => digestStates(request, ids), {
        message: "one of the two Items holds a Digest",
        timeout: STEP_WAIT_MS,
        intervals: [2000, 5000],
      })
      .toContain("digest");
  });

  await test.step("wait for the Topic overview of that Digest", async () => {
    const topic = await digestedTopic(request, ids);

    await expect
      .poll(() => overviewText(request, topic), {
        message: "the Topic page holds a written overview",
        timeout: STEP_WAIT_MS,
        intervals: [2000, 5000],
      })
      .not.toBeNull();
  });

  await test.step("wait for the first article's Digest", async () => {
    await expect
      .poll(() => digestStates(request, [first]), {
        message: "the first article holds a Digest",
        timeout: STEP_WAIT_MS,
        intervals: [2000, 5000],
      })
      .toContain("digest");
  });

  const second =
    await test.step("Paste a second article on the same subject and wait for its Digest", async () => {
      const id = await savedItem(request, { url: SECOND_ARTICLE_LINK });

      await expect
        .poll(async () => (await itemStatus(request, id)).fetch, {
          message: `${SECOND_ARTICLE_LINK} is read`,
          timeout: STEP_WAIT_MS,
          intervals: [2000, 5000],
        })
        .toBe("ok");

      await expect
        .poll(() => digestStates(request, [id]), {
          message: "the second article holds a Digest",
          timeout: STEP_WAIT_MS,
          intervals: [2000, 5000],
        })
        .toContain("digest");

      return id;
    });

  await test.step("wait for the first article as the second article's Related Item", async () => {
    await expect
      .poll(() => relatedOf(request, second), {
        message: "the second article lists the first article as a Related Item",
        timeout: STEP_WAIT_MS,
        intervals: [2000, 5000],
      })
      .toContain(first);
  });
}

if (TARGET === "worker") {
  test("real Pastes of an article and a GitHub repo are read, and their caller-sent Digests publish", async ({
    request,
  }) => {
    await setUpOwner(request);

    await Promise.all(
      [ARTICLE, REPOSITORY].map(async (paste) => {
        const id = await pasteStep(request, paste.label, { url: paste.link, digest: paste.digest });

        await expectCallerDigest(request, id, paste.digest);
      }),
    );
  });
} else {
  test("real Pastes of an article and a GitHub repo are read, and the Claude Code Provider writes a Digest", async ({
    request,
  }) => {
    await setUpOwner(request);

    const ids = await Promise.all([
      pasteStep(request, ARTICLE.label, { url: ARTICLE.link }),
      pasteStep(request, REPOSITORY.label, { url: REPOSITORY.link }),
    ]);

    await saveAndVerifyClaudeCode(request);
    await waitForWikiWork(request, ids);
  });
}

test("a real public X thread saved through the Grok Bot intake is shown after X confirms its posts", async ({
  request,
}) => {
  await savedXThreadThroughIntake(request, owner);
});
