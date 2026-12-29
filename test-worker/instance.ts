import { env, exports } from "cloudflare:workers";
import { z } from "zod";

export const ORIGIN = "https://instance.test";

const OwnerKeySchema = z.object({ ownerKey: z.string() });

const SessionSchema = z.object({ database: z.string() });

export type Call = (method: string, path: string, body?: object) => Promise<Response>;

export async function answerOf<Answer>(
  response: Response,
  schema: z.ZodType<Answer>,
): Promise<Answer> {
  return schema.parse(await response.json());
}

export async function statusAt(url: string, host = new URL(url).host): Promise<number> {
  return (await exports.default.fetch(new Request(url, { headers: { host } }))).status;
}

export async function signedInOwner(): Promise<Call> {
  const kept: Record<string, string> = { origin: ORIGIN };

  const call: Call = (method, path, body) => {
    const headers = new Headers(kept);
    const init: RequestInit = { method, headers };

    if (body !== undefined) {
      headers.set("content-type", "application/json");
      init.body = JSON.stringify(body);
    }

    return exports.default.fetch(new Request(`${ORIGIN}${path}`, init));
  };

  const setup = await call("POST", "/api/setup", { code: env.SETUP_CODE });
  const { ownerKey } = await answerOf(setup, OwnerKeySchema);
  const activated = await call("POST", "/api/owner-key/activate", { key: ownerKey });
  const [cookie] = activated.headers.getSetCookie();

  kept["cookie"] = z.string().parse(cookie?.split(";")[0]);

  const session = await call("GET", "/api/session");

  kept["threadsift-database"] = (await answerOf(session, SessionSchema)).database;

  return call;
}
