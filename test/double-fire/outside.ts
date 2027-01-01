import { z } from "zod";

import { X_API_POST_MICROS, X_API_USER_MICROS } from "../../src/core/contract/x-api-contract.ts";
import { absent, lookup, post, searchPage, user } from "../x-api-fixtures.ts";
import type { Json } from "./facts.ts";
import type { Random } from "./stage.ts";

export const WEBHOOK = "https://bot.test/hook/one";

export const OTHER_WEBHOOK = "https://bot.test/hook/two";

export interface Sent {
  readonly method: string;
  readonly url: string;
  readonly body: string;
}

interface Upload {
  readonly id: string;
  readonly path: string;
  readonly sizes: ReadonlyArray<number>;
}

export interface OutsideState {
  readonly sent: ReadonlyArray<Sent>;
  readonly tasks: ReadonlyArray<BotTask>;
  readonly bucket: ReadonlyArray<readonly [string, number]>;
  readonly uploads: ReadonlyArray<Upload>;
  readonly x: XJob;
}

const LATE_SITE_OPENS = Date.UTC(2027, 2, 1, 18);

export const BotTaskSchema = z.object({
  taskId: z.number(),
  kind: z.string(),
  callbackToken: z.string(),
});

export type BotTask = z.infer<typeof BotTaskSchema>;

export const AskedSchema = z.object({ kind: z.string(), input: z.string() });

const WORDS = "A saved sentence about the quokka that the article keeps for a later day. ".repeat(
  40,
);

const PNG = Uint8Array.fromBase64(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
);

export const textOfPost = (id: string): string =>
  `Post ${id.slice(-4)} says that a plain copy can tear a page of the file.`;

const authorOf = (id: string): string => (id.endsWith("0") ? "someone" : "bob");

export const threadOf = (id: string): string => {
  const reply = String(BigInt(id) + 1n);

  return JSON.stringify({
    post: {
      id,
      author: authorOf(id),
      text: textOfPost(id),
      postedAt: "2026-03-04T09:00:00Z",
      replies: 1,
    },
    replies: [
      {
        id: reply,
        parentId: id,
        author: authorOf(reply),
        text: textOfPost(reply),
        postedAt: "2026-03-04T10:00:00Z",
        likes: 3,
      },
    ],
  });
};

function embedOf(id: string): Response {
  const author = authorOf(id);

  return Response.json({
    url: `https://x.com/${author}/status/${id}`,
    author_name: author,
    author_url: `https://x.com/${author}`,
    html: `<blockquote class="twitter-tweet"><p lang="en" dir="ltr">${textOfPost(id)}</p>&mdash; ${author}</blockquote>`,
  });
}

interface XJob {
  uploaded: boolean;
  billed: number;
  removed: ReadonlyArray<string>;
}

const AUTHORS = { someone: "71", bob: "72" } as const;

const USERS = Object.entries(AUTHORS).map(([name, id]) => user(id, name));

function apiPost(id: string) {
  const root = `${id.slice(0, -1)}0`;

  return post({
    id,
    text: textOfPost(id),
    authorId: id === root ? AUTHORS.someone : AUTHORS.bob,
    conversationId: root,
    createdAt: "2026-03-04T10:00:00.000Z",
    repliedTo: id === root ? undefined : root,
    replyCount: id === root ? 1 : 0,
    likes: 3,
  });
}

function fromXApi({ pathname, searchParams }: URL, state: XJob, method: string): Response {
  const job = () =>
    Response.json({
      data: {
        id: "7",
        status: state.uploaded ? "complete" : "created",
        upload_url: "https://x-api.test/upload",
        download_url: "https://x-api.test/results",
      },
    });

  if (pathname === "/2/compliance/jobs" && method === "POST") {
    state.uploaded = false;

    return job();
  }

  if (pathname === "/2/compliance/jobs/7") return job();

  if (pathname === "/upload") {
    state.uploaded = true;

    return new Response(null, { status: 200 });
  }

  if (pathname === "/results") {
    return new Response(
      state.removed.map((id) => JSON.stringify({ id, action: "delete" })).join("\n"),
    );
  }

  const single = /^\/2\/tweets\/(\d+)$/u.exec(pathname)?.[1];

  if (single !== undefined) {
    state.billed += X_API_POST_MICROS + 2 * X_API_USER_MICROS;

    return Response.json(lookup(apiPost(single), { users: USERS }));
  }

  if (pathname === "/2/tweets") {
    const asked = (searchParams.get("ids") ?? "").split(",");

    state.billed += X_API_POST_MICROS * asked.filter((id) => !state.removed.includes(id)).length;

    return Response.json({
      data: asked.flatMap((id) => (state.removed.includes(id) ? [] : [{ id }])),
      errors: asked.flatMap((id) =>
        state.removed.includes(id) ? absent(id, "resource-not-found").errors : [],
      ),
    });
  }

  if (pathname === "/2/tweets/search/all") {
    const root = /conversation_id:(\d+)/u.exec(searchParams.get("query") ?? "")?.[1] ?? "0";

    state.billed += X_API_POST_MICROS + 2 * X_API_USER_MICROS;

    return Response.json(searchPage([apiPost(String(BigInt(root) + 1n))], USERS));
  }

  if (pathname === "/2/usage/credits") {
    return Response.json({ data: { total_balance: 25 } });
  }

  return new Response(null, { status: 404 });
}

export const articleOf = (title: string): string =>
  `<html><head><title>${title}</title></head><body><article><h1>${title}</h1><p>${WORDS}</p><img src="https://pictures.site.test/${title.length}.png" alt="A map"></article></body></html>`;

export type Fetch = (
  method: string,
  path: string,
  body: Json,
  token: string,
) => Promise<{ status: number; body: string }>;

type Rule = (request: Request, body: string) => Response | Promise<Response | null> | null;

const RelatedInput = z.object({ candidates: z.array(z.object({ id: z.number() })) });

const TidyInput = z.object({
  topics: z.array(z.object({ id: z.number(), name: z.string() })),
  tags: z.array(z.object({ id: z.number(), name: z.string() })),
});

export const DIGEST: Json = {
  title: "Quokkas keep",
  topic: "Animals",
  tags: ["quokka", "islands"],
  summary: "An article about quokkas.",
  keyPoints: ["Quokkas are kept."],
  keptComments: [],
  fromComments: [],
};

export function answerFor(kind: string, input: string): Json {
  switch (kind) {
    case "related_pick": {
      const [first] = RelatedInput.parse(JSON.parse(input)).candidates;

      return {
        picks: first === undefined ? [] : [{ item: first.id, reason: "Both are about quokkas." }],
      };
    }
    case "proposals": {
      const { topics } = TidyInput.parse(JSON.parse(input));

      return {
        topics: topics.slice(0, 1).map(({ id }) => ({ from: [id], to: "Marsupials" })),
        moves: [],
        tags: [],
      };
    }
    default:
      return DIGEST;
  }
}

export function modelAnswer(input: string): Json {
  const parsed: unknown = JSON.parse(input);

  if (RelatedInput.safeParse(parsed).success) return answerFor("related_pick", input);

  return TidyInput.safeParse(parsed).success ? answerFor("proposals", input) : DIGEST;
}

export class Outside {
  readonly sent: Array<Sent>;
  readonly tasks: Array<BotTask>;
  readonly bucket: Map<string, number>;
  readonly uploads: Map<string, Upload>;
  botAnswers = true;
  readonly x: XJob = { uploaded: false, billed: 0, removed: [] };
  rule: Rule = () => null;
  intake: (input: string) => Json = (input) => {
    const id = /status\/(\d+)/u.exec(input)?.[1];

    return id === undefined ? { unavailable: true } : { content: threadOf(id) };
  };

  constructor(from?: OutsideState) {
    this.sent = [...(from?.sent ?? [])];
    this.tasks = [...(from?.tasks ?? [])];
    this.bucket = new Map(from?.bucket);
    this.uploads = new Map(from?.uploads.map((upload) => [upload.id, upload]));
    if (from !== undefined) Object.assign(this.x, from.x);
  }

  state(): OutsideState {
    return {
      sent: [...this.sent],
      tasks: [...this.tasks],
      bucket: [...this.bucket],
      uploads: [...this.uploads.values()],
      x: { ...this.x },
    };
  }

  nextTask(random: Random | null = null): BotTask | null {
    if (!this.botAnswers) return null;

    return this.tasks.splice(random?.below(this.tasks.length) ?? 0, 1)[0] ?? null;
  }

  async answerTask({ taskId, callbackToken }: BotTask, fetch: Fetch): Promise<void> {
    const path = `/api/ai-tasks/${String(taskId)}`;
    const read = await fetch("GET", path, null, callbackToken);

    if (read.status !== 200) return;

    const { kind, input } = AskedSchema.parse(JSON.parse(read.body));
    const answered =
      kind === "x_intake"
        ? await fetch("POST", `${path}/intake`, this.intake(input), callbackToken)
        : await fetch("POST", `${path}/result`, { result: answerFor(kind, input) }, callbackToken);

    if (answered.status === 400) throw new Error(`the answer to ${kind}: ${answered.body}`);
  }

  async answer(request: Request): Promise<Response> {
    const bytes =
      request.method === "GET" || request.method === "HEAD"
        ? new Uint8Array()
        : new Uint8Array(await request.clone().arrayBuffer());
    const body = new TextDecoder().decode(bytes);
    const url = new URL(request.url);

    this.sent.push({
      method: request.method,
      url: request.url,
      body: body.length > 500 ? String(body.length) : body,
    });

    const ruled = await this.rule(request, body);

    if (ruled !== null) return ruled;

    if (url.host === "bot.test") {
      const task = BotTaskSchema.safeParse(JSON.parse(body));

      if (task.success) this.tasks.push(task.data);

      return new Response("{}");
    }

    if (url.host === "bucket.test") {
      const { method } = request;

      return (
        this.fromUpload(method, url, bytes.length) ??
        this.fromBucket(method, url.pathname, bytes.length)
      );
    }

    if (url.host === "late.site.test" && Date.now() < LATE_SITE_OPENS) {
      throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
    }

    if (url.host === "publish.x.com") {
      const id = /(\d+)$/u.exec(url.searchParams.get("url") ?? "")?.[1];

      return id === undefined ? new Response(null, { status: 404 }) : embedOf(id);
    }

    if (url.host === "www.reddit.com") {
      return Response.json({ title: "A thread", author_name: "ada", html: "" });
    }

    if (url.host === "x-api.test") return fromXApi(url, this.x, request.method);

    if (url.host === "api.github.com") {
      return Response.json({ resources: { core: { limit: 5000, remaining: 4999, reset: 0 } } });
    }

    if (url.pathname.endsWith(".png")) {
      return new Response(PNG.slice(), { headers: { "content-type": "image/png" } });
    }

    if (url.host.endsWith("site.test")) {
      return new Response(articleOf(`About ${url.pathname.slice(1)}`), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }

    throw Object.assign(new Error(`no host ${url.host}`), { code: "ENOTFOUND" });
  }

  private fromUpload(method: string, { pathname, searchParams }: URL, size: number) {
    if (searchParams.has("uploads")) {
      const id = `upload-${String(this.sent.length)}`;

      this.uploads.set(id, { id, path: pathname, sizes: [] });

      return new Response(`<R><UploadId>${id}</UploadId></R>`);
    }

    const id = searchParams.get("uploadId");

    if (id === null) return null;

    const upload = this.uploads.get(id);

    if (upload === undefined) return new Response("<Code>NoSuchUpload</Code>", { status: 404 });

    if (method === "PUT") {
      const part = Number(searchParams.get("partNumber"));

      this.uploads.set(id, {
        ...upload,
        sizes: [...upload.sizes.slice(0, part - 1), size, ...upload.sizes.slice(part)],
      });

      return new Response(null, { headers: { etag: `"${String(part)}-${String(size)}"` } });
    }

    this.uploads.delete(id);

    if (method === "DELETE") return new Response(null, { status: 204 });

    this.bucket.set(
      upload.path,
      upload.sizes.reduce((sum, bytes) => sum + bytes, 0),
    );

    return new Response("<CompleteMultipartUploadResult/>");
  }

  private fromBucket(method: string, path: string, size: number): Response {
    if (method === "PUT") {
      this.bucket.set(path, size);

      return new Response(null);
    }

    if (method === "DELETE") {
      this.bucket.delete(path);

      return new Response(null, { status: 204 });
    }

    const held = this.bucket.get(path);

    return held === undefined
      ? new Response(null, { status: 404 })
      : new Response(null, { headers: { "content-length": String(held) } });
  }
}
