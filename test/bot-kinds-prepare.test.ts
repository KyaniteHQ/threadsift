import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { KIND_CASES } from "./bot-kinds-cases.ts";
import { botInstance, openJobOf, selectGrokBot } from "./bot-kinds-fixtures.ts";
import { openJob, openJobOfKind, retireTasks } from "./bot-task-fixtures.ts";
import type { BotJobKind } from "./bot-task-fixtures.ts";
import { jobRow, taskRows } from "./bot-task-rows.ts";
import type { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { thread } from "./x-thread-fixtures.ts";

type Pasted = Omit<Parameters<typeof paste>[2], "url" | "content">;

interface XApiCase {
  readonly kind: BotJobKind;
  readonly items: ReadonlyArray<Pasted>;
  readonly sent: ReadonlyArray<string>;
}

const X_API_CASES: ReadonlyArray<XApiCase> = [
  {
    kind: "digest",
    items: [{ title: "X", noDigest: true }],
    sent: ["Quasar lattice decoder notes, part 0."],
  },
  {
    kind: "related_pick",
    items: [
      { title: "Quasar lattice zero", tags: ["quasar"], topic: "Lattices" },
      { title: "Quasar notes one", tags: ["quasar"], topic: "Lattices" },
      { title: "Quasar lattice decoder two", tags: ["quasar"], topic: "Lattices" },
    ],
    sent: ["Quasar lattice decoder two", "Quasar lattice zero", "Quasar notes one", "Lattices"],
  },
  {
    kind: "topic_overview",
    items: [
      { title: "Alpha one", topic: "Alpha", summary: "Alpha one summary." },
      { title: "Alpha two", topic: "Alpha", summary: "Alpha two summary." },
    ],
    sent: ["Alpha one summary.", "Alpha two summary.", "Alpha one", "Alpha two"],
  },
  {
    kind: "proposals",
    items: [
      { title: "A", tags: ["machine learning", "ml"], topic: "Tensor lattices" },
      { title: "B", tags: ["machine-learning"], topic: "Spin glasses" },
    ],
    sent: ["machine learning", "Tensor lattices"],
  },
  {
    kind: "topic_proposals",
    items: [
      { title: "A", topic: "Machine learning", tags: ["tagqa"] },
      { title: "B", topic: "machine-learning", tags: ["tagqb"] },
      { title: "C", topic: "Games" },
    ],
    sent: ["Machine learning", "machine-learning", "tagqa", "tagqb"],
  },
  {
    kind: "disagreement_proposals",
    items: [
      { title: "A", topic: "Alpha", summary: "Use a file copy." },
      { title: "B", topic: "Alpha", summary: "Never use a file copy." },
    ],
    sent: ["Use a file copy.", "Never use a file copy.", "Alpha"],
  },
];

const SentSchema = z.object({ text: z.string(), context: z.string().nullable() });

function sentText(instance: Instance, jobId: number): string {
  return instance.database
    .rows(
      SentSchema,
      "select text, context from ai_tasks join sent_texts on task_id = id where job_id = ?",
      jobId,
    )
    .map(({ text, context }) => `${text}${context ?? ""}`)
    .join("");
}

async function xItems(instance: Instance, pasted: ReadonlyArray<Pasted>): Promise<Array<number>> {
  const ids: Array<number> = [];

  for (const [at, fields] of pasted.entries()) {
    const id = `19000000000000003${String(at).padStart(2, "0")}`;

    // oxlint-disable-next-line eslint/no-await-in-loop -- each paste takes the next Item id.
    const item = await paste(instance, `x-${String(at)}`, {
      ...fields,
      url: `https://x.com/someone/status/${id}`,
      content: JSON.stringify(
        thread([], { id, text: `Quasar lattice decoder notes, part ${String(at)}.` }),
      ),
    });

    ids.push(item);
  }

  return ids;
}

function markedXApi(instance: Instance): void {
  instance.database.exec("update threads set x_api_read = 1 where source = 'x'");
}

async function ranJob(instance: Instance, kind: BotJobKind, itemId: number) {
  const job =
    kind === "related_pick"
      ? await openJob(instance, itemId)
      : await openJobOfKind(instance, { kind, itemId });

  await executeClaimed(instance.core, job);

  return job.id;
}

describe("what a kind does when there is nothing to ask the bot", () => {
  let instance: Instance;

  before(async () => {
    instance = await botInstance();
  });

  after(() => instance.close());

  it("settles a weekly run with no pairs to compare, closes the job and starts no task", async () => {
    instance.database.exec(
      "insert into items (id, source, kind, normalized_url, original_url, saved_at) values (1, 'article', 'article', 'https://example.com/1', 'https://example.com/1', 1)",
    );

    const job = await openJobOf(instance, { kind: "proposals", itemId: 1 });

    await selectGrokBot(instance);
    await executeClaimed(instance.core, job);

    assert.equal(jobRow(instance, job.id).state, "done");
    assert.equal(instance.database.rowCount("ai_tasks"), 0);
  });
});

describe("a kind whose input holds only Items read through the X API asks the Provider", () => {
  for (const xCase of X_API_CASES) {
    it(xCase.kind, async () => {
      const instance = await botInstance();

      try {
        const ids = await xItems(instance, xCase.items);
        const owner = ids.at(-1) ?? 0;

        await selectGrokBot(instance);
        markedXApi(instance);
        retireTasks(instance);

        const marked = await ranJob(instance, xCase.kind, owner);

        assert.equal(taskRows(instance, "job_id = ?", marked).length, 1);

        const sent = sentText(instance, marked);

        assert.deepEqual(
          xCase.sent.filter((text) => !sent.includes(text)),
          [],
        );
      } finally {
        await instance.close();
      }
    });
  }
});

describe("a Digest of another Item carries the Topic and Tag names that only Items read through the X API use", () => {
  it("sends the names while the Items are marked", async () => {
    const instance = await botInstance();

    try {
      await xItems(instance, [{ title: "X", topic: "Zephyr lattices", tags: ["zephyrtag"] }]);
      const article = await paste(instance, "article", { title: "Article", noDigest: true });

      await selectGrokBot(instance);
      markedXApi(instance);

      const sent = sentText(instance, await ranJob(instance, "digest", article));

      assert.deepEqual(
        [sent.includes("Zephyr lattices"), sent.includes("zephyrtag")],
        [true, true],
      );
    } finally {
      await instance.close();
    }
  });
});

describe("the payload of each kind builds, so the send reaches the network and fails as unreachable", () => {
  for (const kindCase of KIND_CASES) {
    it(kindCase.kind, async () => {
      const instance = await botInstance();

      try {
        const owner = await kindCase.library(instance);
        const job = await openJobOf(instance, { kind: kindCase.kind, itemId: owner });

        await selectGrokBot(instance);
        await executeClaimed(instance.core, job);

        assert.deepEqual(
          taskRows(instance, "job_id = ?", job.id).map(({ state, refusal }) => [state, refusal]),
          [["failed", "unreachable"]],
        );
        assert.deepEqual(
          [jobRow(instance, job.id).state, jobRow(instance, job.id).attempts],
          ["queued", 1],
        );
      } finally {
        await instance.close();
      }
    });
  }
});
