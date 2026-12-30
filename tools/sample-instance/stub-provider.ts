import { createServer } from "node:http";

import { z } from "zod";

import { fakeAnswer } from "./fake-claude.ts";
import { KEEP_ALIVE_MS, onFreePort, stopped } from "./loopback.ts";

const RELATED_PICKS = 2;

const REASON_MAX = 140;

const RelatedInputSchema = z.object({
  source: z.object({ topic: z.string() }),
  candidates: z.array(z.object({ id: z.number(), topic: z.string(), summary: z.string() })),
});

export interface StubProvider {
  readonly address: string;
  readonly stop: () => Promise<void>;
}

function reasonOf(topic: string, summary: string): string {
  const [first = ""] = summary.split("\n");
  const plain = first.replaceAll(/["[\]{}]/gu, "");

  return `Also on ${topic.toLowerCase()}: ${plain}`.slice(0, REASON_MAX);
}

function relatedAnswer(prompt: string) {
  const { source, candidates } = RelatedInputSchema.parse(
    JSON.parse(prompt.slice(prompt.lastIndexOf("\n"))),
  );
  const ranked = candidates.toSorted(
    (a, b) => Number(b.topic === source.topic) - Number(a.topic === source.topic),
  );

  return {
    picks: ranked
      .slice(0, RELATED_PICKS)
      .map(({ id, topic, summary }) => ({ item: id, reason: reasonOf(topic, summary) })),
  };
}

export async function startStubProvider(): Promise<StubProvider> {
  const { server, port } = await onFreePort(() =>
    createServer({ keepAliveTimeout: KEEP_ALIVE_MS }, (request, response) => {
      let prompt = "";

      request.setEncoding("utf8");
      request.on("data", (chunk: string) => {
        prompt += chunk;
      });
      request.on("end", () => {
        try {
          response.end(JSON.stringify(fakeAnswer(relatedAnswer(prompt))));
        } catch (error) {
          process.stderr.write(`${String(error).slice(0, 300)}\n${prompt.slice(0, 600)}\n`);
          response.writeHead(500);
          response.end();
        }
      });
    }),
  );

  return {
    address: `http://127.0.0.1:${String(port)}`,
    stop: () => stopped(server),
  };
}
