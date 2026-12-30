import { createServer } from "node:http";

import { z } from "zod";

import { fakeAnswer, lastLineOf } from "./fake-claude.ts";
import { KEEP_ALIVE_MS, onFreePort, stopped } from "./loopback.ts";
import type { SeedAnswer, SeedItem } from "./seed-types.ts";

const RELATED_PICKS = 2;

const REASON_MAX = 140;

const RelatedInputSchema = z.object({
  source: z.object({ topic: z.string() }),
  candidates: z.array(z.object({ id: z.number(), topic: z.string(), title: z.string() })),
});

const DigestInputSchema = z.object({ comments: z.array(z.object({ id: z.string() })) });

export interface StubProvider {
  readonly address: string;
  readonly stop: () => Promise<void>;
}

function reasonOf(topic: string, title: string): string {
  const plain = title.replaceAll(/["[\]{}]/gu, "");

  return `Also on ${topic.toLowerCase()}: ${plain}`.slice(0, REASON_MAX);
}

function digestAnswer(answers: ReadonlyArray<SeedAnswer>, ids: ReadonlySet<string>) {
  const found = answers.find(({ fromComments }) =>
    fromComments.some(({ comment }) => ids.has(comment)),
  );

  if (found === undefined) throw new Error("No seeded answer names a comment of this prompt.");

  return { language: "en", ...found };
}

function relatedAnswer(sent: unknown) {
  const { source, candidates } = RelatedInputSchema.parse(sent);
  const ranked = candidates.toSorted(
    (a, b) => Number(b.topic === source.topic) - Number(a.topic === source.topic),
  );

  return {
    picks: ranked
      .slice(0, RELATED_PICKS)
      .map(({ id, topic, title }) => ({ item: id, reason: reasonOf(topic, title) })),
  };
}

function answerTo(prompt: string, answers: ReadonlyArray<SeedAnswer>) {
  const sent: unknown = JSON.parse(lastLineOf(prompt));
  const digest = DigestInputSchema.safeParse(sent);

  return digest.success
    ? digestAnswer(answers, new Set(digest.data.comments.map(({ id }) => id)))
    : relatedAnswer(sent);
}

export async function startStubProvider(items: ReadonlyArray<SeedItem>): Promise<StubProvider> {
  const answers = items.flatMap(({ answer }) => (answer === undefined ? [] : [answer]));

  const { server, port } = await onFreePort(() =>
    createServer({ keepAliveTimeout: KEEP_ALIVE_MS }, (request, response) => {
      let prompt = "";

      request.setEncoding("utf8");
      request.on("data", (chunk: string) => {
        prompt += chunk;
      });
      request.on("end", () => {
        try {
          response.end(JSON.stringify(fakeAnswer(answerTo(prompt, answers))));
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
