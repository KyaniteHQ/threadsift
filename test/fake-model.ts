import { listening } from "./loopback-server.ts";
import type { Listening } from "./loopback-server.ts";

export function fakeModel(reply: (prompt: string) => object | Promise<object>): Promise<Listening> {
  return listening(async (request: Request) => Response.json(await reply(await request.text())));
}
