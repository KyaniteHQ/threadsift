import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

import { z } from "zod";

import {
  type StoreAccess,
  type StoreCall,
  chromeAuthorization,
  present,
  sent,
} from "./extension-store-access.ts";
import { ReleaseError } from "./release-versions.ts";

const STORE = "Chrome Web Store";
const API = "https://chromewebstore.googleapis.com";
const UPLOAD_POLL_MS = 5000;
const UPLOAD_POLL_TRIES = 24;
const JSON_HEADERS = { "content-type": "application/json" } as const;

const UploadSchema = z.object({ uploadState: z.string() });
const StatusSchema = z.object({
  submittedItemRevisionStatus: z.object({ state: z.string() }).optional(),
  lastAsyncUploadState: z.string().optional(),
});
const PublishSchema = z.object({
  state: z.string().optional(),
  warningInfo: z
    .object({
      warnings: z.array(z.object({ reason: z.string(), description: z.string() })).optional(),
    })
    .optional(),
});

interface Session {
  readonly authorization: string;
  readonly item: string;
}

function call(session: Readonly<Session>, path: string, extra: Partial<StoreCall>): StoreCall {
  return {
    store: STORE,
    url: `${API}${path.replace("{item}", session.item)}`,
    headers: { authorization: session.authorization },
    ...extra,
  };
}

function post(session: Readonly<Session>, path: string): StoreCall {
  return call(session, path, {
    method: "POST",
    headers: { authorization: session.authorization, ...JSON_HEADERS },
    body: "{}",
  });
}

async function waitForUpload(session: Readonly<Session>, triesLeft: number): Promise<void> {
  if (triesLeft === 0) {
    throw new ReleaseError(
      `${STORE}: the upload was still in progress after ${String((UPLOAD_POLL_MS * UPLOAD_POLL_TRIES) / 1000)} s`,
    );
  }
  await pause(UPLOAD_POLL_MS);
  const status = await present(call(session, "/v2/{item}:fetchStatus", {}), StatusSchema);
  if (status.lastAsyncUploadState === "SUCCEEDED") return;
  if (status.lastAsyncUploadState !== "IN_PROGRESS") {
    throw new ReleaseError(
      `${STORE}: the upload ended as ${status.lastAsyncUploadState ?? "no state"}`,
    );
  }
  await waitForUpload(session, triesLeft - 1);
}

async function upload(session: Readonly<Session>, crxFile: string): Promise<void> {
  const answer = await present(
    call(session, "/upload/v2/{item}:upload", {
      method: "POST",
      headers: {
        authorization: session.authorization,
        "x-goog-upload-protocol": "raw",
        "x-goog-upload-file-name": basename(crxFile),
      },
      body: readFileSync(crxFile),
    }),
    UploadSchema,
  );
  if (answer.uploadState === "IN_PROGRESS") await waitForUpload(session, UPLOAD_POLL_TRIES);
  else if (answer.uploadState !== "SUCCEEDED") {
    throw new ReleaseError(`${STORE}: the upload answered ${answer.uploadState}`);
  }
}

export async function submitChromeCrx(
  access: Readonly<StoreAccess>,
  crxFile: string,
): Promise<void> {
  const session = {
    authorization: await chromeAuthorization(access.chromeSignIn, "write"),
    item: `publishers/${access.chromePublisher}/items/${access.chromeExtension}`,
  };
  const status = await present(call(session, "/v2/{item}:fetchStatus", {}), StatusSchema);
  if (status.submittedItemRevisionStatus?.state === "PENDING_REVIEW") {
    await sent(post(session, "/v2/{item}:cancelSubmission"));
  }
  await upload(session, crxFile);
  const published = await present(post(session, "/v2/{item}:publish"), PublishSchema);
  for (const warning of published.warningInfo?.warnings ?? []) {
    process.stdout.write(`${STORE} warning ${warning.reason}: ${warning.description}\n`);
  }
  process.stdout.write(
    `${STORE}: ${basename(crxFile)} uploaded and submitted, state ${published.state ?? "unknown"}\n`,
  );
}
