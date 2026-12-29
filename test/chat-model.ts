import { z } from "zod";

import type { Json } from "./instance.ts";
import { listening } from "./loopback-server.ts";
import type { Listening } from "./loopback-server.ts";

const TextSchema = z.union([
  z.string(),
  z
    .array(z.object({ text: z.string() }))
    .transform((parts) => parts.map(({ text }) => text).join("")),
]);

const ChatSchema = z.object({ messages: z.array(z.object({ content: TextSchema })) });

interface Question {
  readonly instructions: string;
  readonly input: string;
}

export const chatReply = (content: string, model = "offline") => ({
  id: "reply",
  created: 0,
  model,
  choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
  usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
});

export function chatModel(
  answer: (question: Question) => Json | Promise<Json>,
): Promise<Listening> {
  return listening(async (request: Request) => {
    const { messages } = ChatSchema.parse(await request.json());
    const [instructions = "", input = ""] = messages.map(({ content }) => content);
    const value = await answer({ instructions, input });

    if (value === null) return Response.json({}, { status: 503 });

    return Response.json(chatReply(JSON.stringify(value)));
  });
}
