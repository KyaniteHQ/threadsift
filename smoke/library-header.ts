import type { APIRequestContext } from "@playwright/test";
import { z } from "zod";

import { DATABASE_HEADER } from "../src/core/contract/access-contract.ts";

const SessionSchema = z.object({ database: z.string().min(1) });

export async function libraryHeader(
  request: APIRequestContext,
  session = "/api/session",
): Promise<Readonly<Record<string, string>>> {
  const { database } = SessionSchema.parse(await (await request.get(session)).json());

  return { [DATABASE_HEADER]: database };
}
