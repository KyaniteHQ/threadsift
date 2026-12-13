import type { APIRequestContext } from "@playwright/test";
import { z } from "zod";

import { DATABASE_HEADER } from "../src/core/contract/access-contract.ts";

const SessionSchema = z.object({ database: z.string().min(1) });

export async function shownLibrary(request: APIRequestContext): Promise<string> {
  return SessionSchema.parse(await (await request.get("/api/session")).json()).database;
}

export async function libraryHeader(
  request: APIRequestContext,
): Promise<Readonly<Record<string, string>>> {
  return { [DATABASE_HEADER]: await shownLibrary(request) };
}
