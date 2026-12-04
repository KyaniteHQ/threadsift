import { browser } from "wxt/browser";
import { z } from "zod";

import { REDDIT_CONNECT_STATES } from "../../src/core/contract/reddit-relay-contract.ts";

export const NAMED_FAILURES = [
  "name-not-found",
  "connection-refused",
  "timed-out",
  "secure-connection-failed",
] as const;

export type NamedFailure = (typeof NAMED_FAILURES)[number];

export type CallFailure = NamedFailure | "unknown";

export const ERROR_EVENT_WAIT_MS = 1_000;

export const SaveStateSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("saving") }),
  z.object({ kind: z.literal("saved"), itemUrl: z.string() }),
  z.object({ kind: z.literal("saved-incomplete"), itemUrl: z.string() }),
  z.object({ kind: z.literal("saved-page"), itemUrl: z.string() }),
  z.object({ kind: z.literal("not-configured") }),
  z.object({ kind: z.literal("access-missing") }),
  z.object({ kind: z.literal("page-blocked") }),
  z.object({
    kind: z.enum([
      "non-web-tab",
      "unsupported-short",
      "unsupported-github",
      "unsupported-x",
      "unsupported-reddit",
    ]),
  }),
  z.object({ kind: z.literal("token-refused") }),
  z.object({ kind: z.literal("scope-refused") }),
  z.object({ kind: z.literal("delete-refused") }),
  z.object({ kind: z.literal("too-large") }),
  z.object({ kind: z.literal("private-link") }),
  z.object({ kind: z.literal("unsupported-link") }),
  z.object({ kind: z.literal("thread-kept") }),
  z.object({ kind: z.literal("budget-spent") }),
  z.object({ kind: z.enum(NAMED_FAILURES) }),
  z.object({ kind: z.literal("unreachable") }),
  z.object({ kind: z.literal("failed") }),
]);

export type SaveState = z.infer<typeof SaveStateSchema>;

export const ANSWER_DEADLINE_MS = 10_000;

export const ConfigViewSchema = z.object({
  origin: z.string().nullable(),
  hasToken: z.boolean(),
  fill: z.boolean(),
});

export type ConfigView = z.infer<typeof ConfigViewSchema>;

export const SettingsRequestSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("save"), origin: z.string(), token: z.string().nullable() }),
  z.object({ kind: z.literal("fill"), on: z.boolean() }),
]);

export type SettingsRequest = z.infer<typeof SettingsRequestSchema>;

export const ADDRESS_CHECKS = [
  "works",
  ...NAMED_FAILURES,
  "unreachable",
  "not-instance",
  "instance-outdated",
  "token-refused",
  "scope-refused",
  "check-failed",
] as const;

export type AddressCheck = (typeof ADDRESS_CHECKS)[number];

const AccessResultSchema = z.enum(["reconciled", "kept"]);

export const ChangeAnswerSchema = z.discriminatedUnion("write", [
  z.object({
    write: z.literal("done"),
    stored: ConfigViewSchema,
    access: AccessResultSchema,
    check: z.enum(ADDRESS_CHECKS).nullable(),
  }),
  z.object({
    write: z.enum(["failed", "token-needed"]),
    stored: ConfigViewSchema,
    access: AccessResultSchema,
  }),
]);

export type ChangeAnswer = z.infer<typeof ChangeAnswerSchema>;

export const RedditRequestSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("read") }),
  z.object({ kind: z.literal("connect") }),
  z.object({ kind: z.literal("disconnect") }),
]);

export type RedditRequest = z.infer<typeof RedditRequestSchema>;

export const RedditAnswerSchema = z.object({ state: z.enum(REDDIT_CONNECT_STATES) });

export type RedditAnswer = z.infer<typeof RedditAnswerSchema>;

interface AskOptions {
  readonly deadlineMs: number;
  readonly request?: SettingsRequest | RedditRequest;
}

export function ask<Schema extends z.ZodType>(
  name: string,
  schema: Schema,
  { deadlineMs, request }: Readonly<AskOptions>,
): Promise<z.output<Schema>> {
  const port = browser.runtime.connect({ name });

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      port.disconnect();
      reject(new Error(`the background worker gave no "${name}" answer in ${deadlineMs} ms`));
    }, deadlineMs);

    port.onMessage.addListener((message) => {
      clearTimeout(timer);
      port.disconnect();

      const answer = schema.safeParse(message);

      if (answer.success) resolve(answer.data);
      else reject(new Error(`the background worker sent an unreadable "${name}" answer`));
    });

    port.onDisconnect.addListener(() => {
      clearTimeout(timer);
      reject(new Error(`the background worker closed the "${name}" port`));
    });

    if (request !== undefined) port.postMessage(request);
  });
}
