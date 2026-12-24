import assert from "node:assert/strict";

import { z } from "zod";

import { DATABASE_HEADER, LIBRARY_CHANGED_CODE } from "../src/core/contract/access-contract.ts";
import { SessionStateSchema } from "../src/core/contract/access-wire.ts";
import { propose } from "./accept-fixtures.ts";
import type { Json, Instance } from "./instance.ts";
import { proposeTopics } from "./topic-accept-fixtures.ts";

export const WRONG_KEY = "tso_" + "x".repeat(43);

export const LIBRARY_CHANGED = { status: 412, code: LIBRARY_CHANGED_CODE } as const;

const CodeSchema = z.object({ code: z.string().optional() });

export async function databaseNameOf(instance: Instance): Promise<string> {
  const session = await instance.read("GET", "/api/session", SessionStateSchema);

  assert.ok(session.state === "signed-in", `the session check answers ${session.state}`);

  return session.database;
}

export async function sentFromLibrary(
  instance: Instance,
  database: string,
  [method, path, body]: readonly [string, string, Json],
) {
  const answer = await instance.send(method, path, body, { [DATABASE_HEADER]: database });

  return { status: answer.status, code: CodeSchema.parse(JSON.parse(answer.body || "{}")).code };
}

export function proposedMerges(instance: Instance) {
  return {
    accepted: propose(instance, ["alpha", "beta"]),
    rejected: proposeTopics(instance, ["Databases", "Networks"]),
  };
}
