import { z } from "zod";

import { HOUR_MS, MINUTE_MS } from "../../src/core/contract/time-units.ts";
import { selectorIn } from "../highlight-selector.ts";
import { passkeyDevice } from "../passkey-device.ts";
import { NO_FACTS } from "./facts.ts";
import type { Facts, Json, Start } from "./facts.ts";
import { WEBHOOK, articleOf } from "./outside.ts";
import { ORIGIN, SETUP_CODE, World } from "./world.ts";

export const SITE = { origin: ORIGIN, host: "instance.test" };

const X_POST = "1900000000000000010";

export const OTHER_X_POST = "1900000000000000020";

export const PASSAGE = "about the quokka that the article keeps";

const SavedSchema = z.object({ item: z.object({ id: z.number() }) });

const ItemSchema = z.object({
  item: z.object({
    revision: z.number(),
    postText: z.string().nullable(),
    note: z.object({ revision: z.number() }),
    highlights: z.object({ revisions: z.object({ post: z.number() }) }),
  }),
});

const KeySchema = z.object({ ownerKey: z.string() });

export const SessionSchema = z.object({ database: z.string(), signIn: z.json() });

export const ChallengeSchema = z.object({ challenge: z.string() });

const PasskeysSchema = z.object({ passkeys: z.array(z.object({ id: z.number() })) });

const HighlightSchema = z.object({ highlight: z.object({ id: z.number() }) });

export const TokenSchema = z.object({ value: z.string(), token: z.object({ id: z.number() }) });

const TidyingsSchema = z.object({ tidyings: z.array(z.object({ id: z.number() })) });

export const ExportSchema = z.object({ id: z.number() });

const BegunSchema = z.object({ id: z.number(), partBytes: z.number() });

interface Base {
  readonly world: World;
  readonly facts: Facts;
}

export const xLink = (id: string) => `https://x.com/someone/status/${id}`;

export async function itemOf(world: World, id: number) {
  const { item } = await world.read(ItemSchema, "GET", `/api/v1/items/${String(id)}`);

  return item;
}

export async function saved(world: World, body: Json): Promise<number> {
  const { item } = await world.read(SavedSchema, "POST", "/api/v1/items", body);

  return item.id;
}

export function openTidying(world: World, itemId: number): Promise<void> {
  return world.exec(
    `insert into jobs (kind, item_id, state, attempts, stale_requeues, next_attempt_at) values ('tidy', ${String(itemId)}, 'queued', 0, 0, 0)`,
  );
}

async function fresh(): Promise<Base> {
  return { world: await World.start("container"), facts: NO_FACTS };
}

async function issued(): Promise<Base> {
  const { world, facts } = await fresh();
  const { ownerKey } = await world.read(KeySchema, "POST", "/api/setup", { code: SETUP_CODE });

  return { world, facts: { ...facts, key: ownerKey } };
}

async function owned(): Promise<Base> {
  const { world, facts } = await issued();

  await world.done("POST", "/api/owner-key/activate", { key: facts.key });
  world.keepCookie();

  const { database, signIn } = await world.read(SessionSchema, "GET", "/api/session");

  world.who = { ...world.who, library: database };

  return { world, facts: { ...facts, library: database, signIn } };
}

export async function challengeFor(world: World, { key }: Facts): Promise<string> {
  const { challenge } = await world.read(ChallengeSchema, "POST", "/api/passkeys/challenge", {
    proof: { currentKey: key },
    quiet: false,
  });

  return challenge;
}

async function keyed(): Promise<Base> {
  const { world, facts } = await owned();
  const device = passkeyDevice();
  const challenge = await challengeFor(world, facts);

  await world.done("POST", "/api/passkeys", {
    proof: { currentKey: facts.key },
    quiet: false,
    challenge,
    credential: device.created({ ...SITE, challenge }),
  });

  const { passkeys } = await world.read(PasskeysSchema, "GET", "/api/passkeys");

  return { world, facts: { ...facts, device, passkey: passkeys[0]?.id ?? 0 } };
}

async function withBot(): Promise<Base> {
  const { world, facts } = await owned();

  await world.done("PUT", "/api/settings/grok-bot", { webhookUrl: WEBHOOK, key: "bot-key" });
  await world.done("PUT", "/api/settings/ai", { provider: "grok-bot" });

  return { world, facts };
}

export const shrinking = (request: Request) =>
  new URL(request.url).pathname === "/shrinks"
    ? new Response(articleOf("About shrinks").replace(/(<p>.{1200}).*<\/p>/u, "$1</p>"), {
        headers: { "content-type": "text/html; charset=utf-8" },
      })
    : null;

async function savedAndRead(world: World, url: string, forMs = MINUTE_MS): Promise<number> {
  const id = await saved(world, { url });

  await world.drain(forMs);

  return id;
}

async function marked(world: World, id: number): Promise<number> {
  const path = `/api/items/${String(id)}`;
  const item = await itemOf(world, id);
  const { highlight } = await world.read(HighlightSchema, "POST", `${path}/highlights`, {
    target: { kind: "post" },
    revision: item.highlights.revisions.post,
    selector: selectorIn(item.postText ?? "", PASSAGE),
  });

  await world.done("PUT", `${path}/highlights/${String(highlight.id)}/note`, {
    body: "A remark.",
    revision: 0,
  });
  await world.done("PUT", `${path}/note`, {
    body: "A note to keep.",
    revision: item.note.revision,
  });

  return highlight.id;
}

async function library(): Promise<Base> {
  const { world, facts } = await withBot();
  const one = await savedAndRead(world, "https://a.site.test/one");
  const two = await savedAndRead(world, "https://a.site.test/two");

  await savedAndRead(world, "https://a.site.test/three");

  const shrinks = await savedAndRead(world, "https://a.site.test/shrinks");

  world.outside.rule = shrinking;
  await savedAndRead(world, "https://a.site.test/shrinks");
  world.outside.rule = () => null;

  const reddit = await savedAndRead(
    world,
    "https://www.reddit.com/r/links/comments/abc/a_post/",
    HOUR_MS,
  );
  const { revision } = await itemOf(world, reddit);

  await world.done("PUT", `/api/items/${String(reddit)}/text`, {
    text: "A first text of the post that the owner pasted by hand.",
    revision,
  });
  await world.drain(MINUTE_MS);
  await world.alone(() =>
    world.send("POST", "/api/v1/items", { url: "https://gone.nowhere.test/page" }),
  );

  const highlight = await marked(world, one);
  const agent = await world.read(TokenSchema, "POST", "/api/tokens", {
    name: "Agent",
    scopes: ["read", "add", "change", "delete"],
  });
  const spare = await world.read(TokenSchema, "POST", "/api/tokens", {
    name: "Spare",
    scopes: ["read"],
  });

  await openTidying(world, one);
  await world.worked();

  const { tidyings } = await world.read(TidyingsSchema, "GET", "/api/tidyings");

  return {
    world,
    facts: {
      ...facts,
      one,
      two,
      shrinks,
      reddit,
      highlight,
      token: agent.value,
      tokenId: agent.token.id,
      spareId: spare.token.id,
      tidying: tidyings[0]?.id ?? 0,
    },
  };
}

async function onX(): Promise<Base> {
  const { world, facts } = await withBot();

  await world.done("PUT", "/api/settings/x-api", { token: "synthetic-token" });
  await world.done("PUT", "/api/settings/x", { reader: "x-api" });

  return { world, facts: { ...facts, one: await savedAndRead(world, xLink(X_POST), HOUR_MS) } };
}

export async function exportOf(world: World): Promise<number> {
  const { id } = await world.read(ExportSchema, "GET", "/api/export");

  return id;
}

async function exported(): Promise<Base> {
  const { world, facts } = await library();

  await world.done("POST", "/api/export");
  await world.drain(HOUR_MS);

  const exportId = await exportOf(world);
  const zip = await world.downloaded(`/api/export/${String(exportId)}/download`);

  return { world, facts: { ...facts, exportId, zip } };
}

async function uploading(): Promise<Base> {
  const source = await exported();

  source.world.close();

  const { world, facts } = await owned();

  return { world, facts: { ...facts, zip: source.facts.zip } };
}

const BASES = {
  fresh,
  issued,
  owned,
  keyed,
  bot: withBot,
  library,
  x: onX,
  exported,
  uploading,
};

export type BaseName = keyof typeof BASES;

const built = new Map<BaseName, Promise<Start>>();

async function builtNow(name: BaseName): Promise<Start> {
  const { world, facts } = await BASES[name]();

  try {
    return { snapshot: await world.snapshot(), facts, others: facts };
  } finally {
    world.close();
  }
}

export function baseOf(name: BaseName): Promise<Start> {
  const start = built.get(name) ?? builtNow(name);

  built.set(name, start);

  return start;
}

export async function restoring(
  world: World,
  { zip }: Facts,
  upTo: "begun" | "sent" | "started",
): Promise<Pick<Facts, "restore">> {
  const { id, partBytes } = await world.read(BegunSchema, "POST", "/api/restore", {
    bytes: zip.length,
    parts: 1,
  });
  const path = `/api/restore/${String(id)}`;

  if (zip.length > partBytes) throw new Error("the Export has more than one part");

  if (upTo !== "begun") {
    const { status } = await world.alone(() => world.sendBytes("PUT", `${path}/parts/1`, zip));

    if (status > 299) throw new Error(`the part answered ${String(status)}`);
  }

  if (upTo === "started") await world.done("POST", `${path}/start`);

  return { restore: id };
}
