import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { ORIGIN, answerOf, signedInOwner, statusAt } from "./instance.ts";
import type { Call } from "./instance.ts";

const JOB_WAIT_MS = 15_000;

const ARTICLE_URL = "https://article.test/quokka";

const ItemSchema = z.object({
  item: z.object({ id: z.number(), status: z.string(), title: z.string().nullable() }),
});

const DetailSchema = z.object({ item: z.object({ postText: z.string().nullable() }) });

const ListSchema = z.object({ items: z.array(z.object({ id: z.number() })) });

const ProvidersSchema = z.object({ providers: z.array(z.string()) });

const VerifiedSchema = z.object({
  kind: z.string(),
  reason: z.string(),
  status: z.number().nullable(),
});

const ReceivedSchema = z.array(z.object({ url: z.string(), authorization: z.string().nullable() }));

const SentSchema = z.array(
  z.object({
    method: z.string(),
    url: z.string(),
    authorization: z.string().nullable(),
    length: z.string().nullable(),
  }),
);

const CopySchema = z.object({ lastGood: z.object({ bytes: z.number() }).nullable() });

const objectOf = (url: string | undefined) => url?.split("?")[0];

async function receivedBy(host: string) {
  const all = await answerOf(await fetch("https://recorder.test/"), ReceivedSchema);

  return all.filter(({ url }) => new URL(url).host === host);
}

async function lastGoodCopy(call: Call) {
  return (await answerOf(await call("GET", "/api/daily-copy"), CopySchema)).lastGood;
}

async function verifiedXApiToken(call: Call, token: string) {
  const saved = await call("PUT", "/api/settings/x-api", { token });

  expect(saved.status).toBe(200);

  return answerOf(await call("POST", "/api/settings/x-api/verify"), VerifiedSchema);
}

describe("the built Worker", () => {
  let call: Call;

  beforeAll(async () => {
    call = await signedInOwner();
  });

  const saved = async (host: string) => {
    const answer = await call("POST", "/api/v1/items", { url: `https://${host}/page` });
    const { code } = await answerOf(answer, z.object({ code: z.string().optional() }));

    return [answer.status, code];
  };

  it("offers the Grok Bot as the only Provider", async () => {
    const settings = await answerOf(await call("GET", "/api/settings/ai"), ProvidersSchema);

    expect(settings.providers).toEqual(["grok-bot"]);
  });

  it("answers only requests for the host of its public origin", async () => {
    const session = `${ORIGIN}/api/session`;
    const own = ["instance.test", "INSTANCE.test", "instance.test:443"];
    const foreign = ["evil.example", "instance.test:8443", "instance.test@evil.example"];
    const elsewhere = [
      "https://evil.example/api/session",
      "https://evil.example/share",
      "https://evil.example/",
      "https://sub.instance.test/api/session",
      "https://instance.test.evil.example/api/session",
      "https://instance.test:8443/api/session",
      "http://localhost/api/session",
    ];

    await expect(Promise.all(own.map((host) => statusAt(session, host)))).resolves.toStrictEqual(
      own.map(() => 200),
    );
    await expect(
      Promise.all([
        ...foreign.map((host) => statusAt(session, host)),
        ...elsewhere.map((url) => statusAt(url)),
        ...elsewhere.map((url) => statusAt(url, "instance.test")),
      ]),
    ).resolves.toStrictEqual([...foreign, ...elsewhere, ...elsewhere].map(() => 403));
  });

  it("opens a pasted link, then saves it and fetches it in a job that goes through the queue", async () => {
    const pasted = await call("POST", "/api/v1/items", { url: ARTICLE_URL });

    expect(pasted.status).toBe(201);

    const { item } = await answerOf(pasted, ItemSchema);
    const path = `/api/v1/items/${String(item.id)}`;
    const status = async () =>
      answerOf(await call("GET", `/api/items/${String(item.id)}/status`), ItemSchema);

    await expect
      .poll(async () => (await status()).item.status, { timeout: JOB_WAIT_MS })
      .toBe("ready");

    const jobs = await env.DB.prepare("select kind, state from jobs").all();
    const detail = await answerOf(await call("GET", path), DetailSchema);
    const found = await answerOf(await call("GET", "/api/items?q=quokka"), ListSchema);
    const missed = await answerOf(await call("GET", "/api/v1/items?q=wombat"), ListSchema);

    expect((await status()).item.title).toBe("A quokka article");
    expect(detail.item.postText).toContain("A saved sentence about the quokka");
    expect(found.items).toStrictEqual([{ id: item.id }]);
    expect(missed.items).toStrictEqual([]);
    expect(jobs.results).toStrictEqual([{ kind: "fetch", state: "done" }]);
    await expect(receivedBy("article.test")).resolves.toStrictEqual([
      { url: ARTICLE_URL, authorization: null },
      { url: ARTICLE_URL, authorization: null },
    ]);
  });

  it("tells a host that does not exist from one that cannot be reached and one that refuses it", async () => {
    await expect(saved("no-host.test")).resolves.toStrictEqual([400, "gone"]);
    await expect(saved("down.test")).resolves.toStrictEqual([202, "waiting"]);
    await expect(saved("busy.test")).resolves.toStrictEqual([201, undefined]);
  });

  it("streams the daily copy to the bucket in one signed upload of a known length", async () => {
    await exports.default.scheduled({ cron: "* * * * *" });

    await expect.poll(() => lastGoodCopy(call), { timeout: JOB_WAIT_MS }).not.toBeNull();

    const sent = await answerOf(await fetch("https://recorder.test/"), SentSchema);
    const toBucket = sent.filter(({ url }) => new URL(url).host === "bucket.test");
    const upload = toBucket.find(({ method }) => method === "PUT");

    expect(toBucket.map(({ method }) => method)).toStrictEqual(["HEAD", "PUT", "HEAD"]);
    expect(upload?.length).toBe(String((await lastGoodCopy(call))?.bytes));
    expect(upload?.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=copy-key-id\/\d{8}\/us-east-1\/s3\/aws4_request, /u,
    );
  });

  it("streams a daily copy of more than 5 MiB to the bucket in parts of a known length", async () => {
    const before = (await answerOf(await fetch("https://recorder.test/"), SentSchema)).length;

    await env.DB.prepare(
      "update items set post_text = replace(hex(zeroblob(85000)), '00', 'A long line of text. ')",
    ).all();
    await env.DB.prepare("update exports set copy_layout = ''").all();
    await env.DB.prepare("delete from scheduled_runs").all();
    await exports.default.scheduled({ cron: "* * * * *" });

    await expect
      .poll(async () => (await lastGoodCopy(call))?.bytes ?? 0, { timeout: JOB_WAIT_MS })
      .toBeGreaterThan(5 * 1024 * 1024);

    const after = (await answerOf(await fetch("https://recorder.test/"), SentSchema)).slice(before);
    const sent = after.filter(({ url }) => objectOf(url) === objectOf(after.at(-1)?.url));
    const made = sent.map(({ method, url, length }) => {
      const query = new URL(url).searchParams;
      const what = query.has("uploads") ? "uploads" : (query.get("partNumber") ?? "");

      return { line: `${method} ${what}`.trim(), length: Number(length) };
    });
    const lengths = made.filter(({ line }) => /^PUT \d/u.test(line)).map(({ length }) => length);

    expect(made.map(({ line }) => line)).toStrictEqual([
      "HEAD",
      "POST uploads",
      "DELETE",
      "POST uploads",
      "HEAD",
      "PUT 1",
      "PUT 2",
      "HEAD",
      "POST",
      "HEAD",
    ]);
    expect(lengths[0]).toBe(5 * 1024 * 1024);
    expect(lengths.reduce((sum, length) => sum + length, 0)).toBe(
      (await lastGoodCopy(call))?.bytes,
    );
    expect(sent.map(({ authorization }) => authorization?.slice(0, 16))).toStrictEqual(
      sent.map(() => "AWS4-HMAC-SHA256"),
    );
  });

  it("does not follow a redirect, so a token never reaches the second host", async () => {
    const answer = await verifiedXApiToken(call, "redirected-token");

    await expect(receivedBy("elsewhere.test")).resolves.toStrictEqual([]);
    await expect(receivedBy("x-api.test")).resolves.toContainEqual({
      url: "https://x-api.test/2/usage/credits",
      authorization: "Bearer redirected-token",
    });
    expect(answer).toStrictEqual({ kind: "refused", reason: "api-refused", status: 302 });
  });

  it("takes Cloudflare's 530 page as an origin it could not reach, not as its answer", async () => {
    await expect(verifiedXApiToken(call, "unreachable-token")).resolves.toStrictEqual({
      kind: "refused",
      reason: "api-unreachable",
      status: null,
    });
    await expect(receivedBy("x-api.test")).resolves.toContainEqual({
      url: "https://x-api.test/2/usage/credits",
      authorization: "Bearer unreachable-token",
    });
  });
});
