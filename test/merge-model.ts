import assert from "node:assert/strict";

import { z } from "zod";

import { Instance, SECRET_KEY } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import { listening } from "./loopback-server.ts";
import { moveClaimBack, nextSweep } from "./weekly-claim-fixtures.ts";

const TextSchema = z.union([
  z.string(),
  z
    .array(z.object({ text: z.string() }))
    .transform((parts) => parts.map(({ text }) => text).join("")),
]);

const ChatSchema = z.object({ messages: z.array(z.object({ content: TextSchema })) });

const TagsSentSchema = z.object({ tags: z.array(z.object({ id: z.number(), name: z.string() })) });

export type Merge = readonly [from: number, into: number];

interface Asked {
  readonly input: string;
  readonly sent: z.infer<typeof TagsSentSchema>["tags"];
}

export async function mergeModel() {
  const asked: Array<Asked> = [];
  const script = { answer: (): ReadonlyArray<Merge> => [] };

  const { url, stop } = await listening(async (request: Request) => {
    const { messages } = ChatSchema.parse(await request.json());
    const [system, user] = messages.map(({ content }) => content);
    let result: object = { merges: [], disagreements: [] };

    if (system?.startsWith("Find the Tags") === true && user !== undefined) {
      asked.push({ input: user, sent: TagsSentSchema.parse(JSON.parse(user)).tags });
      result = {
        merges: script.answer().map(([from, into]) => ({ from, into, reason: "One concept." })),
      };
    }

    const message = { role: "assistant", content: JSON.stringify(result) };

    return Response.json({
      id: "reply",
      created: 0,
      model: "offline",
      choices: [{ index: 0, message, finish_reason: "stop" }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    });
  });

  return { url, stop, asked, script };
}

export type MergeModel = Awaited<ReturnType<typeof mergeModel>>;

export async function libraryWithout(): Promise<Instance> {
  const instance = await Instance.start({ secretKey: SECRET_KEY });

  await instance.setUp();

  return instance;
}

export async function saveModel(instance: Instance, model: MergeModel): Promise<void> {
  const saved = await instance.send("PUT", "/api/settings/ai", {
    provider: "openai-compatible",
    baseUrl: `${model.url}/v1`,
    model: "offline",
    key: "not-used",
  });

  assert.equal(saved.status, 200);
}

export const tagId = (instance: Instance, name: string): number =>
  instance.database.count("select id as n from tags where name = ?", name);

export function addTag(instance: Instance, name: string, items = 1): void {
  instance.database.exec("insert into tags (key, name) values (?, ?)", name, name);
  instance.database.exec(
    "insert into item_tags (item_id, tag_id) select id, ? from items order by id limit ?",
    tagId(instance, name),
    items,
  );
}

const tagChecks = (instance: Instance) =>
  instance.database.rows(
    z.object({ state: z.string() }),
    "select state from ai_tasks where kind = 'proposals' and state <> 'running' order by id",
  );

export const openMerges = (instance: Instance) =>
  instance.database
    .rows(
      z.object({ merge: z.string() }),
      `select f.name || ' > ' || i.name as merge from tag_merge_proposals as m
        join proposals as p on p.id = m.proposal_id
        join tags as f on f.id = m.from_tag_id join tags as i on i.id = m.into_tag_id
        where p.state = 'open' order by p.id`,
    )
    .map(({ merge }) => merge);

export async function dueCheck(instance: Instance): Promise<void> {
  instance.database.exec("update jobs set state = 'done', claim_expires = null");
  moveClaimBack(instance, "proposals");
  await nextSweep(instance);
}

export async function weeklyCheck(instance: Instance): Promise<string> {
  const earlier = tagChecks(instance).length;

  await dueCheck(instance);

  const ended = await until(
    "the weekly Tag check",
    () => ({
      checks: tagChecks(instance),
      open: instance.database.count("select count(*) as n from jobs where state <> 'done'"),
    }),
    (now): now is typeof now => now.checks.length > earlier || now.open === 0,
  );

  return ended.checks.length === earlier ? "not asked" : (ended.checks.at(-1)?.state ?? "");
}
