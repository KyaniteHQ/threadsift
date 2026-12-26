import assert from "node:assert/strict";

import { describe, it } from "vitest";
import { z } from "zod";

import type { HttpAiConnection } from "../src/core/contract/ai-contract.ts";
import { runHttp } from "../src/features/ai/core/ai-executor.ts";
import { listening } from "./loopback-server.ts";

const AnswerSchema = z.object({ title: z.string(), tags: z.array(z.object({ name: z.string() })) });

const ANSWER = { title: "Two drives", tags: [{ name: "storage" }] };

const TASK = {
  schema: AnswerSchema,
  instructions: "Name the page.",
  input: "The page.",
  maxOutputTokens: 500,
};

type Provider = HttpAiConnection["provider"];

const anthropic = (text: string) => ({
  type: "message",
  id: "reply",
  model: "answering-model",
  role: "assistant",
  content: [{ type: "text", text }],
  stop_reason: "end_turn",
  usage: { input_tokens: 1, output_tokens: 1 },
});

const responses = (text: string) => ({
  id: "reply",
  created_at: 0,
  model: "answering-model",
  object: "response",
  status: "completed",
  output: [
    {
      type: "message",
      id: "message",
      role: "assistant",
      status: "completed",
      content: [{ type: "output_text", text, annotations: [] }],
    },
  ],
  usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
});

const chat = (content: string) => ({
  id: "reply",
  created: 0,
  model: "answering-model",
  choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
  usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
});

const PROVIDERS = [
  ["anthropic", anthropic],
  ["openai", responses],
  ["xai", responses],
  ["openrouter", chat],
  ["openai-compatible", chat],
] as const satisfies ReadonlyArray<readonly [Provider, (text: string) => object]>;

interface Asking {
  readonly signal?: AbortSignal;
  readonly effort?: string;
  readonly zeroPrice?: boolean;
}

async function asked(
  provider: Provider,
  answer: () => Response | Promise<Response>,
  { signal = AbortSignal.timeout(10_000), effort, zeroPrice = false }: Asking = {},
) {
  const bodies: Array<string> = [];

  const server = await listening(async (request: Request) => {
    bodies.push(await request.text());

    return answer();
  });

  await using cleanup = new AsyncDisposableStack();
  cleanup.defer(server.stop);

  const execution = await runHttp(
    (input, init) => fetch(input, init),
    {
      ...TASK,
      config: { kind: "http", provider, baseUrl: `${server.url}/v1`, model: "m", key: "k", effort },
    },
    signal,
    zeroPrice,
  );

  return { bodies, execution };
}

describe.for(PROVIDERS)("a task for %s", ([provider, reply]) => {
  it("sends the instructions, the input and the shape of the answer, and reads the answer", async () => {
    const { bodies, execution } = await asked(provider, () =>
      Response.json(reply(JSON.stringify(ANSWER))),
    );

    assert.deepEqual(execution, {
      kind: "done",
      result: ANSWER,
      answeredBy: ["answering-model"],
    });
    assert.equal(bodies.length, 1);

    for (const part of [TASK.instructions, TASK.input, '"tags"', '"additionalProperties":false']) {
      assert.ok(bodies[0]?.includes(part) === true, `${part} is missing in ${String(bodies[0])}`);
    }
  });

  it.for(["{}", "no JSON", ""])("refuses the answer “%s”", async (text) => {
    const { bodies, execution } = await asked(provider, () => Response.json(reply(text)));

    assert.deepEqual(execution, { kind: "refused", reason: "no-json", status: null });
    assert.equal(bodies.length, 1);
  });

  it("does not follow a redirect with the key", async () => {
    const { bodies, execution } = await asked(provider, () =>
      Response.redirect("http://127.0.0.1:9/"),
    );

    assert.deepEqual(execution, { kind: "refused", reason: "redirected", status: null });
    assert.equal(bodies.length, 1);
  });

  it("stops waiting when the task is stopped", async () => {
    const stop = new AbortController();

    const { execution } = await asked(
      provider,
      () => {
        stop.abort();

        return Promise.withResolvers<Response>().promise;
      },
      { signal: stop.signal },
    );

    assert.deepEqual(execution, { kind: "refused", reason: "timeout", status: null });
  });

  it("asks once when the Provider is busy, and keeps the wait it names", async () => {
    const before = Date.now();
    const { bodies, execution } = await asked(provider, () =>
      Response.json({}, { status: 429, headers: { "retry-after": "60" } }),
    );

    assert.equal(bodies.length, 1);
    assert.ok(execution.kind === "refused" && "retryAt" in execution);
    assert.ok(execution.retryAt >= before + 60_000 && execution.retryAt <= Date.now() + 60_000);
  });
});

async function sent(provider: Provider, reply: (text: string) => object, asking: Asking) {
  const { bodies } = await asked(
    provider,
    () => Response.json(reply(JSON.stringify(ANSWER))),
    asking,
  );

  return bodies.join("");
}

describe("what the owner set for a Provider reaches it", () => {
  it("limits the answer, with room for thinking at Anthropic", async () => {
    assert.match(await sent("openai", responses, {}), /"max_output_tokens":500\b/u);
    assert.match(await sent("anthropic", anthropic, {}), /"max_tokens":16500\b/u);
  });

  it("asks OpenRouter for free models only", async () => {
    const body = await sent("openrouter", chat, { zeroPrice: true, effort: "high" });

    assert.match(body, /"max_price":\{"prompt":"0","completion":"0"/u);
    assert.match(body, /"reasoning":\{"effort":"high"\}/u);
  });
});

it.for([400, 422])(
  "names the effort when the Provider answers %s because of it",
  async (status) => {
    const { execution } = await asked(
      "openai",
      () =>
        Response.json(
          { error: { message: "Unsupported value: 'reasoning.effort'", type: "invalid_request" } },
          { status },
        ),
      { effort: "extreme" },
    );

    assert.deepEqual(execution, { kind: "refused", reason: "invalid-effort", status });
  },
);

it("refuses an answer that the limit cut off, even when it reads as whole", async () => {
  const whole = anthropic(JSON.stringify(ANSWER));
  const { execution } = await asked("anthropic", () =>
    Response.json({ ...whole, stop_reason: "max_tokens" }),
  );

  assert.deepEqual(execution, { kind: "refused", reason: "cut-off", status: null });
});
