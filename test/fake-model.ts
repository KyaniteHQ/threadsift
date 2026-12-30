import { fakeAnswer, fakeFailure } from "../tools/sample-instance/fake-claude.ts";
import type { Json } from "./instance.ts";
import { listening } from "./loopback-server.ts";
import type { Listening } from "./loopback-server.ts";

export const lastLineOf = (prompt: string) => prompt.slice(prompt.lastIndexOf("\n") + 1);

export function fakeModel(answer: (prompt: string) => Json | Promise<Json>): Promise<Listening> {
  return listening(async (request: Request) => {
    const value = await answer(await request.text());

    return Response.json(value === null ? fakeFailure(503) : fakeAnswer(value));
  });
}
