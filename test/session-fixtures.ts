import assert from "node:assert/strict";

import { z } from "zod";

import { DATABASE_HEADER, LIBRARY_CHANGED_CODE } from "../src/core/contract/access-contract.ts";
import {
  CreatedTokenResponseSchema,
  SessionStateSchema,
} from "../src/core/contract/access-wire.ts";
import { propose } from "./accept-fixtures.ts";
import { selectorIn } from "./highlight-selector.ts";
import { ORIGIN } from "./instance.ts";
import type { Json, Instance } from "./instance.ts";
export {
  identityChangesBySeededRestore,
  resumedAfterGiveUps,
} from "./restore-identity-fixtures.ts";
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

export async function sentWithoutLibrary(
  instance: Instance,
  [method, path, body]: readonly [string, string, Json],
) {
  const answer = await instance.fetch(path, {
    method,
    headers: { origin: ORIGIN, cookie: instance.ownerCookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  return { status: answer.status, code: CodeSchema.parse(await answer.json()).code };
}

export function proposedMerges(instance: Instance) {
  return {
    accepted: propose(instance, ["alpha", "beta"]),
    rejected: proposeTopics(instance, ["Databases", "Networks"]),
  };
}

export function highlightOf(item: Awaited<ReturnType<Instance["detail"]>>, passage: string) {
  return {
    target: { kind: "post" },
    revision: item.highlights.revisions.post,
    selector: selectorIn(item.postText ?? "", passage),
  } as const;
}

export async function deletedWithToken(instance: Instance, id: number): Promise<number> {
  const { value } = await instance.read("POST", "/api/tokens", CreatedTokenResponseSchema, {
    name: "deletes",
    scopes: ["delete"],
  });

  return (await instance.sendWithToken(value, "DELETE", `/api/items/${String(id)}`)).status;
}

type Write = readonly [string, string, Json];

export async function answersFromLibrary(
  instance: Instance,
  database: string,
  writes: readonly [Write, ...Array<Write>],
) {
  const answers: Array<[string, Awaited<ReturnType<typeof sentFromLibrary>>]> = [];

  for (const write of writes) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Each write must meet the library the writes before it left.
    answers.push([write[1], await sentFromLibrary(instance, database, write)]);
  }

  answers.push(
    ["an empty library name", await sentFromLibrary(instance, "", writes[0])],
    ["no library header", await sentWithoutLibrary(instance, writes[0])],
  );

  return answers;
}

export function rowsWritesTouch(instance: Instance) {
  return {
    jobs: instance.database.rowCount("jobs"),
    tags: instance.database.rowCount("tags"),
    open: instance.database.rowCount("proposals", "state = 'open'"),
  };
}
