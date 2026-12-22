import assert from "node:assert/strict";
import { createServer } from "node:http";

import { z } from "zod";

import { bestEffort } from "../src/core/kernel/failure-log.ts";
import { parsedJson } from "../src/core/kernel/parsed-json.ts";
import type { Instance } from "./instance.ts";
import { until } from "./library-fixtures.ts";

export interface PromptRecorder {
  readonly prompts: () => ReadonlyArray<string>;
  readonly stop: () => Promise<void>;
}

const AskedSchema = z.object({
  messages: z.array(z.object({ role: z.string(), content: z.string() })),
});

function promptOf(body: string): string {
  const { messages } = AskedSchema.parse(JSON.parse(body));

  return messages
    .filter(({ role }) => role === "user")
    .map(({ content }) => content)
    .join("\n");
}

function recorder(status?: number): Promise<PromptRecorder & { readonly url: string }> {
  const bodies: Array<string> = [];

  const server = createServer((request, response) => {
    const chunks: Array<Buffer> = [];

    request.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
    });
    request.on("end", () => {
      bodies.push(Buffer.concat(chunks).toString());
      if (status === undefined) response.destroy();
      else response.writeHead(status).end();
    });
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = z.object({ port: z.number() }).parse(server.address());

      resolve({
        url: `http://127.0.0.1:${String(port)}/v1`,
        prompts: () => bodies.map((body) => promptOf(body)),
        stop: () =>
          new Promise((done) => {
            server.close(() => {
              done();
            });
            server.closeAllConnections();
          }),
      });
    });
  });
}

export async function saveRecordingProvider(
  instance: Instance,
  status?: number,
): Promise<PromptRecorder> {
  const provider = await recorder(status);

  try {
    const saved = await instance.send("PUT", "/api/settings/ai", {
      provider: "openai-compatible",
      baseUrl: provider.url,
      model: "offline",
      key: "not-used",
    });

    assert.equal(saved.status, 200, saved.body);
    return provider;
  } catch (error) {
    await bestEffort({ event: "test-setup-cleanup-failed", fields: {} }, provider.stop);
    throw error;
  }
}

export async function sentAs<Sent>(
  provider: PromptRecorder,
  schema: z.ZodType<Sent>,
  asked: (sent: Sent) => boolean = () => true,
): Promise<Sent> {
  const [sent] = await until(
    "the Provider received the prompt",
    () =>
      provider.prompts().flatMap((prompt) => {
        const parsed = parsedJson(schema, prompt);

        return parsed !== null && asked(parsed) ? [parsed] : [];
      }),
    (found) => found.length > 0,
  );

  assert.ok(sent !== undefined);
  return sent;
}
