import { ErrorResponseSchema } from "../src/core/contract/error-wire.ts";
import type { Instance, Json } from "./instance.ts";

export interface Credential {
  readonly id: number | string;
  readonly token: string | null;
}

export function postToTask(
  instance: Instance,
  { id, token }: Readonly<Credential>,
  route: "result" | "intake",
  body: Json,
  extra: Readonly<Record<string, string>> = {},
): Promise<Response> {
  const headers = new Headers({ "content-type": "application/json", ...extra });

  if (token !== null) headers.set("authorization", `Bearer ${token}`);

  return instance.fetch(`/api/ai-tasks/${String(id)}/${route}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

export async function answered(
  instance: Instance,
  who: Readonly<Credential>,
  body: Json,
  extra: Readonly<Record<string, string>> = {},
): Promise<{
  readonly status: number;
  readonly text: string;
  readonly challenge: string | null;
}> {
  const response = await postToTask(instance, who, "result", body, extra);

  return {
    status: response.status,
    text: await response.text(),
    challenge: response.headers.get("www-authenticate"),
  };
}

export function errorOf(text: string): string {
  return ErrorResponseSchema.parse(JSON.parse(text)).error;
}
