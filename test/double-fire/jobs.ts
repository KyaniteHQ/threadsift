import { z } from "zod";

import { HOUR_MS } from "../../src/core/contract/time-units.ts";
import {
  OTHER_X_POST,
  baseOf,
  exportOf,
  itemOf,
  openTidying,
  restoring,
  saved,
  xLink,
} from "./bases.ts";
import type { Facts, Json } from "./facts.ts";
import { AskedSchema, BotTaskSchema, OTHER_WEBHOOK, answerFor } from "./outside.ts";
import type { BotTask } from "./outside.ts";
import { A_PAGE, SUPPLIED } from "./routes.ts";
import { asAgent, call, linesOfItem } from "./scenario.ts";
import type { Act, Scenario } from "./scenario.ts";
import { World } from "./world.ts";
import type { Telling } from "./world.ts";

const ONE_LINK = "https://a.site.test/four";

const THIRD_X_POST = "1900000000000000030";

const ROOM_FOR_ONE_MICROS = 60_000;

const IdsSchema = z.array(z.object({ id: z.number() }));

async function openJobs(world: World, kind = "%"): Promise<ReadonlyArray<number>> {
  const rows = await world.rows(
    `select id from jobs where state <> 'done' and kind like '${kind}' order by id desc`,
  );

  return IdsSchema.parse(rows).map(({ id }) => id);
}

async function withJob<Held extends Partial<Facts>>(world: World, held: Held) {
  const [job] = await openJobs(world);

  if (job === undefined) throw new Error("no job is open");

  return { ...held, job };
}

async function ran(world: World, job: number): Promise<null> {
  await (world.target === "container" ? world.nextJob() : world.deliver(job));

  return null;
}

const runJob: Act = (world, { job }) => ran(world, job);

async function runFirst(world: World): Promise<null> {
  const jobs = await openJobs(world);

  return ran(world, jobs.at(-1) ?? 0);
}

const oneTick: Act = async (world) => {
  await world.tick();

  return null;
};

const passing = (hours: number) => (world: World) => {
  world.pass(hours * HOUR_MS);

  return Promise.resolve({});
};

async function pasted(world: World, url = ONE_LINK) {
  return withJob(world, { four: await saved(world, { url }) });
}

async function upToDigest(world: World) {
  const { four } = await pasted(world);

  await world.workedOnce();

  return withJob(world, { four });
}

async function botAnswers(world: World, task: BotTask | null): Promise<void> {
  if (task === null) return;

  await world.alone(() =>
    world.outside.answerTask(task, (method, path, body, token) =>
      world.fromBot(method, path, body, token),
    ),
  );
}

async function upToAnswer(world: World) {
  const held = await upToDigest(world);

  await world.workedOnce();
  await botAnswers(world, world.outside.nextTask());

  return held;
}

async function upToPick(world: World) {
  const held = await upToAnswer(world);

  await world.workedOnce();

  const picks = await openJobs(world, "related_pick");

  if (picks.length === 0) throw new Error("no pick is open");

  return withJob(world, held);
}

async function upToTidying(world: World, { one }: Facts) {
  await openTidying(world, one);

  const held = await withJob(world, {});

  world.messages.push({ jobId: held.job, dueAt: 0 });

  return held;
}

async function byCli(world: World): Promise<void> {
  await world.done("PUT", "/api/settings/ai", {
    provider: "claude-code",
    choice: "recommended",
  });
}

async function toldTask(world: World, task: BotTask | null | undefined) {
  if (task === null || task === undefined) throw new Error("the bot got no task");

  const path = `/api/ai-tasks/${String(task.taskId)}`;
  const { status, body } = await world.alone(() =>
    world.fromBot("GET", path, null, task.callbackToken),
  );

  if (status !== 200) throw new Error(`the task answered ${String(status)}: ${body}`);

  const { kind, input } = AskedSchema.parse(JSON.parse(body));
  const isPost = kind === "x_intake";
  const answer: Json = isPost ? world.outside.intake(input) : { result: answerFor(kind, input) };

  return { task, answerPath: path + (isPost ? "/intake" : "/result"), answer };
}

async function withTask(world: World, held: Partial<Facts>): Promise<Partial<Facts>> {
  await world.workedOnce();

  return { ...held, ...(await toldTask(world, world.outside.nextTask())) };
}

async function upToVerification(world: World) {
  await world.done("PUT", "/api/settings/x", { reader: "grok-bot" });

  const { four } = await pasted(world, xLink(OTHER_X_POST));

  await world.workedOnce();
  await botAnswers(world, world.outside.nextTask());

  return withJob(world, { four });
}

const answered =
  (body?: Json): Act =>
  (world, { answerPath, answer, task }) =>
    world.fromBot("POST", answerPath, body ?? answer, task.callbackToken);

const removal = call("DELETE", "/api/v1/items/:four");

const RIVAL: Json = {
  result: {
    title: "Another title",
    topic: "Rivals",
    tags: ["rival"],
    summary: "Another summary.",
    keyPoints: ["Another point."],
    keptComments: [],
    fromComments: [],
  },
};

async function lostWebhook(world: World): Promise<BotTask | undefined> {
  const lost: Array<BotTask> = [];

  world.outside.rule = (request, body) => {
    if (new URL(request.url).host !== "bot.test") return null;

    lost.push(BotTaskSchema.parse(JSON.parse(body)));

    throw new DOMException("The operation timed out.", "TimeoutError");
  };
  await world.workedOnce();
  world.outside.rule = () => null;

  return lost[0];
}

async function lateWebhook(world: World, held: Partial<Facts>): Promise<Partial<Facts>> {
  const late = await lostWebhook(world);

  if (late === undefined) throw new Error("no webhook was sent");

  world.outside.botAnswers = false;
  await world.elapse(HOUR_MS);
  world.outside.botAnswers = true;

  return { ...held, ...(await toldTask(world, world.outside.tasks.splice(0).at(-1))), late };
}

async function exporting(world: World) {
  await world.done("POST", "/api/export");

  return withJob(world, { exportId: await exportOf(world) });
}

async function cutRestore(world: World, facts: Facts, at: number) {
  const held = await restoring(world, facts, "started");

  await world.stage.run(
    { world: () => world.nextJob() },
    { fault: { actor: "world", at, how: "die-after" } },
  );
  await world.restarted();

  return withJob(world, held);
}

const KEPT = {
  Items: "select normalized_url, title, author, post_text, saved_at from items",
  Digests:
    "select normalized_url, d.title, d.key_points from digests d join items on items.id = d.item_id",
  Notes: "select normalized_url, body from notes join items on items.id = notes.item_id",
  Highlights:
    "select normalized_url, exact, h.note from highlights h join items on items.id = h.item_id",
  Tags: "select normalized_url, name from item_tags join items on items.id = item_id join tags on tags.id = tag_id",
};

async function restoresWhole(world: World): Promise<ReadonlyArray<string>> {
  const exportId = await exportOf(world);
  const zip = await world.downloaded(`/api/export/${String(exportId)}/download`);
  const { snapshot, facts } = await baseOf("owned");
  const empty = await World.start("container", snapshot);

  try {
    await restoring(empty, { ...facts, zip }, "started");
    await empty.drain(HOUR_MS);

    const problems: Array<string> = [];

    for (const [name, sql] of Object.entries(KEPT)) {
      const [held, restored] = [await world.rows(sql), await empty.rows(sql)].map((rows) =>
        rows.map((row) => JSON.stringify(row)).toSorted(),
      );

      if (held?.join("\n") !== restored?.join("\n")) {
        problems.push(`the Restore of the Export differs in ${name}`);
      }
    }

    return problems;
  } finally {
    empty.close();
  }
}

function copyHeld({ outside }: World): Promise<ReadonlyArray<string>> {
  return Promise.resolve(outside.bucket.size === 0 ? ["no copy of the day is in the bucket"] : []);
}

async function withinTheDayLimit(world: World): Promise<ReadonlyArray<string>> {
  const over = await world.rows(
    "select day, micros from x_api_spend where micros > (select day_limit_micros from x_api_settings)",
  );

  return over.map((row) => `spent over the day limit: ${JSON.stringify(row)}`);
}

const COPY_READY = "select id from exports where copy_url is not null and state = 'ready'";

async function copying(world: World, upTo: string) {
  if ((await world.rows(COPY_READY)).length > 0) throw new Error("a Daily copy is open already");

  world.pass(24 * HOUR_MS);
  await world.alone(() => world.tick());

  while ((await world.rows(`${COPY_READY} and ${upTo}`)).length === 0) {
    if (!(await world.workedOnce())) throw new Error("the Daily copy did not get that far");
  }

  return withJob(world, {});
}

async function copyingLarge(world: World, { one }: Facts, upTo: string) {
  await world.exec(
    `update items set post_text = replace(hex(zeroblob(75000)), '00', 'Item ' || id || ' says. ') where id <> ${String(one)}`,
  );

  return copying(world, upTo);
}

const sendsCopy = (name: string, upTo: string): Scenario => ({
  name,
  covers: "job export",
  base: "library",
  copies: true,
  free: ["files"],
  check: copyHeld,
  arrange: (world, facts) => copyingLarge(world, facts, upTo),
  fire: runJob,
  other: call("DELETE", "/api/v1/items/:two"),
});

const byNote = call("PUT", "/api/items/:two/note", { body: "A note during the run.", revision: 0 });

const READ_LINES = linesOfItem("(?:a.site.test/four|x.com/)");

const POST_LINES = linesOfItem("x.com/");

const READ_FAILED: ReadonlyArray<Telling> = [
  {
    why: "the Item names the failed read and offers Try again",
    line: READ_LINES,
    sql: "select 1 from items where fetch_result in ('timeout', 'network') or reason in ('timeout', 'network')",
  },
  {
    why: "the Item marks the picture that did not come",
    line: READ_LINES,
    sql: "select 1 from media where outcome = 'failed'",
  },
];

const NO_ROOM: Telling = {
  why: "either post may take the room, and the other says that its replies wait",
  line: POST_LINES,
  sql: "select 1 from items where x_note = 'api-replies-over-limit'",
};

const NOT_PAID_TWICE: ReadonlyArray<Telling> = [
  {
    why: "a paid call is never sent twice by itself, and the Item says so",
    line: POST_LINES,
    sql: "select 1 from items where x_note in ('api-not-repeated', 'api-replies-unanswered')",
  },
];

export const JOBS: ReadonlyArray<Scenario> = [
  {
    name: "a busy library",
    stormOnly: "it fires many calls in a row, so its own scenarios test each of them alone",
    covers: "queue delivery",
    base: "x",
    tells: [...READ_FAILED, ...NOT_PAID_TWICE],
    free: ["related_items"],
    fire: async (world) => {
      for (const url of [ONE_LINK, `${ONE_LINK}-b`, `${ONE_LINK}-c`, xLink(OTHER_X_POST)]) {
        await world.send("POST", "/api/v1/items", { url });
      }

      return world.send("POST", "/api/export");
    },
  },
  {
    name: "fetch job",
    tells: READ_FAILED,
    covers: "job fetch",
    base: "library",
    arrange: (world) => pasted(world),
    fire: runJob,
    other: removal,
  },
  {
    name: "fetch job and a page from the browser",
    tells: READ_FAILED,
    covers: "job fetch",
    base: "library",
    isPair: true,
    arrange: (world) => pasted(world),
    fire: runJob,
    other: call("POST", "/api/v1/items", { url: ONE_LINK, page: A_PAGE }),
  },
  {
    name: "fetch job for a post, by the bot",
    covers: "job fetch",
    base: "bot",
    arrange: async (world) => {
      await world.done("PUT", "/api/settings/x", { reader: "grok-bot" });

      return pasted(world, xLink(OTHER_X_POST));
    },
    fire: runJob,
    other: removal,
  },
  {
    name: "fetch job for a post, by the X API",
    tells: NOT_PAID_TWICE,
    covers: "job fetch",
    base: "x",
    arrange: (world) => pasted(world, xLink(OTHER_X_POST)),
    fire: runJob,
    other: removal,
  },
  {
    name: "fetch job for a post and the removal of the X token",
    tells: NOT_PAID_TWICE,
    covers: "job fetch",
    base: "x",
    isPair: true,
    arrange: (world) => pasted(world, xLink(OTHER_X_POST)),
    fire: runJob,
    other: call("DELETE", "/api/settings/x-api"),
  },
  {
    name: "fetch jobs for two posts with room for one",
    tells: [...NOT_PAID_TWICE, NO_ROOM],
    covers: "job fetch",
    base: "x",
    isPair: true,
    arrange: async (world) => {
      await world.exec(
        `update x_api_spend set micros = (select day_limit_micros from x_api_settings) - ${String(ROOM_FOR_ONE_MICROS)}`,
      );
      await pasted(world, xLink(OTHER_X_POST));

      return pasted(world, xLink(THIRD_X_POST));
    },
    fire: (world) => runFirst(world),
    other: runJob,
    check: withinTheDayLimit,
  },
  {
    name: "digest job",
    covers: "job digest",
    base: "library",
    arrange: (world) => upToDigest(world),
    fire: runJob,
    other: removal,
  },
  {
    name: "digest job and another language",
    covers: "job digest",
    base: "library",
    isPair: true,
    arrange: (world) => upToDigest(world),
    fire: runJob,
    other: call("PUT", "/api/settings/ai/language", { language: "tr" }),
  },
  {
    name: "digest job by a program",
    covers: "job digest",
    base: "library",
    only: "container",
    arrange: async (world) => {
      await byCli(world);

      return upToDigest(world);
    },
    fire: runJob,
    other: removal,
  },
  {
    name: "digest job that takes the answer",
    covers: "job digest",
    base: "library",
    arrange: (world) => upToAnswer(world),
    fire: runJob,
    other: removal,
  },
  {
    name: "pick job",
    covers: "job related_pick",
    base: "library",
    arrange: (world) => upToPick(world),
    fire: runJob,
    other: removal,
  },
  {
    name: "pick job by a program",
    covers: "job related_pick",
    base: "library",
    only: "container",
    arrange: async (world) => {
      await byCli(world);

      const held = await upToDigest(world);

      await world.workedOnce();

      return withJob(world, held);
    },
    fire: runJob,
    other: removal,
  },
  {
    name: "tidy job",
    covers: "job tidy",
    base: "library",
    arrange: upToTidying,
    fire: runJob,
    other: call("DELETE", "/api/v1/items/:two"),
  },
  {
    name: "tidy job by a program",
    covers: "job tidy",
    base: "library",
    only: "container",
    arrange: async (world, facts) => {
      await byCli(world);

      const { revision } = await itemOf(world, facts.one);

      return { ...(await upToTidying(world, facts)), revision };
    },
    fire: runJob,
    other: asAgent("PATCH", "/api/v1/items", (facts) => ({
      library: facts.library,
      changes: [
        {
          id: facts.one,
          revision: facts.revision,
          title: "A corrected title",
          topic: "Mammals",
          tags: ["fur"],
        },
      ],
    })),
  },
  {
    name: "verify job",
    covers: "job x_verify",
    base: "bot",
    arrange: (world) => upToVerification(world),
    fire: runJob,
    other: removal,
  },
  {
    name: "export job",
    covers: "job export",
    base: "library",
    arrange: (world) => exporting(world),
    fire: runJob,
    other: call("DELETE", "/api/export?id=:exportId"),
  },
  {
    name: "copy job that sends the Daily copy",
    covers: "job export",
    base: "library",
    copies: true,
    free: ["files"],
    check: copyHeld,
    arrange: (world) => copying(world, "true"),
    fire: runJob,
    other: call("DELETE", "/api/v1/items/:two"),
  },
  sendsCopy("copy job that opens an upload in parts", "json_extract(tally, '$.upload') is null"),
  sendsCopy("copy job that sends parts", "json_array_length(tally, '$.upload.etags') = 0"),
  sendsCopy("copy job that joins the parts", "json_array_length(tally, '$.upload.etags') > 0"),
  {
    name: "export job and a note",
    covers: "job export",
    base: "library",
    isPair: true,
    arrange: (world) => exporting(world),
    fire: runJob,
    other: byNote,
  },
  {
    name: "export job whose zip is restored",
    covers: "job export",
    base: "library",
    drainMs: 2 * HOUR_MS,
    free: ["files"],
    arrange: (world) => exporting(world),
    fire: runJob,
    check: restoresWhole,
  },
  {
    name: "export job and a delete",
    covers: "job export",
    base: "library",
    isPair: true,
    arrange: (world) => exporting(world),
    fire: runJob,
    other: call("DELETE", "/api/v1/items/:two"),
  },
  {
    name: "restore job",
    covers: "job restore",
    base: "uploading",
    arrange: async (world, facts) => withJob(world, await restoring(world, facts, "started")),
    fire: runJob,
    other: call("DELETE", "/api/restore/:restore"),
  },
  {
    name: "restore job and a link",
    refuses: {
      call: "other",
      why: "a Restore holds the library, so a link is refused until it ends",
    },
    covers: "job restore",
    base: "uploading",
    isPair: true,
    arrange: async (world, facts) => withJob(world, await restoring(world, facts, "started")),
    fire: runJob,
    other: call("POST", "/api/v1/items", { url: ONE_LINK }),
  },
  {
    name: "restore job of an undo",
    covers: "job restore",
    base: "uploading",
    arrange: async (world, facts) => {
      const held = await cutRestore(world, facts, 40);

      await world.done("DELETE", `/api/restore/${String(held.restore)}`);

      return withJob(world, held);
    },
    fire: runJob,
  },
  { name: "tick", covers: "tick", base: "library", arrange: passing(2), fire: oneTick },
  {
    name: "tick with a link that waits",
    covers: "tick",
    base: "library",
    arrange: async (world) => {
      await world.alone(() =>
        world.send("POST", "/api/v1/items", { url: "https://late.site.test/page" }),
      );
      world.pass(9 * HOUR_MS);

      return {};
    },
    fire: oneTick,
  },
  {
    name: "tick of the X check",
    covers: "tick",
    base: "x",
    arrange: (world) => {
      world.outside.x.removed = ["1900000000000000011"];

      return passing(24)(world);
    },
    fire: oneTick,
  },
  {
    name: "tick of the Daily copy",
    free: ["exports", "files"],
    check: copyHeld,
    covers: "tick",
    base: "library",
    copies: true,
    arrange: passing(24),
    fire: oneTick,
  },
  {
    name: "tick with a picture",
    tells: [
      {
        why: "a run that was cut off leaves the Item without a picture, and it is tried again a day later",
        line: /^- (?:media .*"made:codex"|files items file )/u,
        sql: "select 1 where not exists (select 1 from media where source_url = 'made:codex')",
      },
    ],
    covers: "tick",
    base: "library",
    only: "container",
    pictures: true,
    arrange: passing(2),
    fire: oneTick,
  },
  {
    name: "tick with a picture after a run that was cut off",
    tells: [
      {
        why: "a run that was cut off leaves the Item without a picture, and it is tried again a day later",
        line: /^- (?:media .*"made:codex"|files items file )/u,
        sql: "select 1 where not exists (select 1 from media where source_url = 'made:codex')",
      },
    ],
    covers: "tick",
    base: "library",
    only: "container",
    pictures: true,
    arrange: async (world) => {
      await passing(2)(world);
      await world.alone(() => world.tick());
      await world.exec(
        "delete from media where source_url = 'made:codex'; delete from scheduled_runs where task glob 'picture*'",
      );

      return passing(25)(world);
    },
    fire: oneTick,
  },
  {
    name: "bot answers a digest",
    covers: "POST /api/ai-tasks/:id/result",
    base: "library",
    arrange: async (world) => withTask(world, await upToDigest(world)),
    fire: answered(),
    other: answered(RIVAL),
  },
  {
    name: "bot answers a digest of a deleted Item",
    covers: "POST /api/ai-tasks/:id/result",
    base: "library",
    isPair: true,
    arrange: async (world) => withTask(world, await upToDigest(world)),
    fire: answered(),
    other: removal,
  },
  {
    name: "bot answers while its address changes",
    covers: "POST /api/ai-tasks/:id/result",
    base: "library",
    isPair: true,
    arrange: async (world) => withTask(world, await upToDigest(world)),
    fire: answered(),
    other: call("PUT", "/api/settings/grok-bot", { webhookUrl: OTHER_WEBHOOK, key: "other-key" }),
  },
  {
    name: "bot answers while the Digest is sent by an agent",
    covers: "POST /api/ai-tasks/:id/result",
    base: "library",
    isPair: true,
    arrange: async (world) => withTask(world, await upToDigest(world)),
    fire: answered(),
    other: asAgent("POST", "/api/v1/items", { url: ONE_LINK, digest: SUPPLIED }),
  },
  {
    name: "bot reports an error",
    covers: "POST /api/ai-tasks/:id/result",
    base: "library",
    arrange: async (world) => withTask(world, await upToDigest(world)),
    fire: answered({ error: "no answer" }),
    other: answered(),
  },
  {
    name: "bot answers a pick",
    covers: "POST /api/ai-tasks/:id/result",
    base: "library",
    arrange: async (world) => withTask(world, await upToPick(world)),
    fire: answered(),
    other: answered({ result: { picks: [] } }),
  },
  {
    name: "bot answers a tidying",
    covers: "POST /api/ai-tasks/:id/result",
    base: "library",
    arrange: async (world, facts) => withTask(world, await upToTidying(world, facts)),
    fire: answered(),
    other: answered({ result: { topics: [], moves: [], tags: [] } }),
  },
  {
    name: "bot answers a post",
    covers: "POST /api/ai-tasks/:id/intake",
    base: "bot",
    arrange: async (world) => {
      await world.done("PUT", "/api/settings/x", { reader: "grok-bot" });

      return withTask(world, await pasted(world, xLink(OTHER_X_POST)));
    },
    fire: answered(),
    other: answered({ unavailable: true }),
  },
  {
    name: "bot answers a post of a deleted Item",
    covers: "POST /api/ai-tasks/:id/intake",
    base: "bot",
    isPair: true,
    arrange: async (world) => {
      await world.done("PUT", "/api/settings/x", { reader: "grok-bot" });

      return withTask(world, await pasted(world, xLink(OTHER_X_POST)));
    },
    fire: answered(),
    other: removal,
  },
  {
    name: "webhook that arrives an hour late",
    refuses: { call: "fire", why: "its job sent the task again, and the old task is closed" },
    covers: "webhook to the Grok Bot",
    base: "library",
    arrange: async (world) => lateWebhook(world, await upToDigest(world)),
    fire: (world, { late, answer }) =>
      world.fromBot(
        "POST",
        `/api/ai-tasks/${String(late.taskId)}/result`,
        answer,
        late.callbackToken,
      ),
    other: answered(),
  },
  {
    name: "bot answers before the send is recorded",
    covers: "webhook to the Grok Bot",
    base: "library",
    arrange: (world) => upToDigest(world),
    outside: (world) => {
      world.answerAtOnce();
    },
    fire: runJob,
  },
];
