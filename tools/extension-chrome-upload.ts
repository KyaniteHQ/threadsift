import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

import { z } from "zod";

import {
  CHROME,
  type ChromeItem,
  chromeUrl,
  holdsVersion,
  isHoldingState,
  readChromeItem,
} from "./extension-chrome-item.ts";
import { type RefusalResult, judgeUpload, shown } from "./extension-chrome-refusal.ts";
import {
  type StoreAccess,
  type StoreAnswer,
  type StoreCall,
  attempted,
  chromeAuthorization,
  refusal,
  sent,
} from "./extension-store-access.ts";
import { ReleaseError, compare, parseVersion } from "./release-versions.ts";

export { type RefusalResult, refusalReport } from "./extension-chrome-refusal.ts";

const POLL_MS = 5000;
const UPLOAD_WAIT_MS = 120_000;
const RECONCILE_WAIT_MS = 60_000;
const JSON_HEADERS = { "content-type": "application/json" } as const;

const UploadSchema = z.object({ uploadState: z.string(), crxVersion: z.string().optional() });
const PublishSchema = z.object({
  state: z.string(),
  warningInfo: z
    .object({
      warnings: z.array(z.object({ reason: z.string(), description: z.string() })).optional(),
    })
    .optional(),
});

interface Session {
  readonly access: Readonly<StoreAccess>;
  readonly authorization: string;
  readonly version: string;
  readonly crx: string;
}

interface Polled<T> {
  readonly value: T;
  readonly settled: boolean;
}

function dashboard(version: string): string {
  return `Open the Package tab of the item in the Chrome Developer Dashboard. If it shows a draft of version ${version}, submit it for review there and do not rerun the job`;
}

function say(text: string): void {
  process.stdout.write(`${CHROME}: ${text}\n`);
}

function revisionText(name: string, revision: ChromeItem["published"]): string {
  return `${name} ${revision === undefined ? "none" : `${revision.state} ${revision.versions.join(", ")}`.trim()}`;
}

function describe(item: Readonly<ChromeItem>): string {
  return `${revisionText("published", item.published)}, ${revisionText("submitted", item.submitted)}, last upload ${item.lastUpload ?? "none"}`;
}

function read(session: Readonly<Session>, deadlineMs?: number): Promise<ChromeItem> {
  return readChromeItem(session.access, session.authorization, deadlineMs);
}

function uploadCall(session: Readonly<Session>): StoreCall {
  return {
    store: CHROME,
    url: chromeUrl(session.access, "upload", true),
    method: "POST",
    headers: {
      authorization: session.authorization,
      "x-goog-upload-protocol": "raw",
      "x-goog-upload-file-name": basename(session.crx),
    },
    body: readFileSync(session.crx),
  };
}

function postCall(session: Readonly<Session>, method: string): StoreCall {
  return {
    store: CHROME,
    url: chromeUrl(session.access, method),
    method: "POST",
    headers: { authorization: session.authorization, ...JSON_HEADERS },
    body: "{}",
  };
}

async function poll<T>(
  until: number,
  readOnce: (leftMs: number) => Promise<T>,
  settled: (value: T) => boolean,
): Promise<Polled<T>> {
  const value = await readOnce(Math.max(until - Date.now(), 1));
  if (settled(value)) return { value, settled: true };
  if (Date.now() + POLL_MS >= until) return { value, settled: false };
  await pause(POLL_MS);
  return poll(until, readOnce, settled);
}

function consumedBy(item: Readonly<ChromeItem>, previous: string | undefined): boolean {
  return previous !== undefined && holdsVersion(item, previous);
}

function unconsumed(state: string, version: string, previous: string | undefined): string {
  if (state === "IN_PROGRESS") return "";
  return previous === undefined
    ? ", and no earlier stable release is known to show it as submitted"
    : `, and the store shows neither a submitted nor a published ${previous}, the release before ${version}, so the upload is not known to be one this job submitted`;
}

function refuseDraft(
  item: Readonly<ChromeItem>,
  version: string,
  previous: string | undefined,
): void {
  const state = item.lastUpload;
  if (state !== "IN_PROGRESS" && state !== "SUCCEEDED") return;
  if (state === "SUCCEEDED" && consumedBy(item, previous)) return;
  throw new ReleaseError(
    `${CHROME}: an upload of the last 24 hours is ${state}${unconsumed(state, version, previous)}. The API names neither its version nor its time, so a draft of ${version} may exist, and nothing was uploaded. Open the Package tab of the item in the Chrome Developer Dashboard and discard any draft there. fetchStatus reports the last upload of the past 24 hours only, so this stop clears 24 hours after that upload. The API gives no upload time, so rerun the job 24 hours after this failed run at the latest`,
  );
}

function isOlder(versions: readonly string[], version: string): boolean {
  const wanted = parseVersion(version);
  return (
    wanted !== undefined &&
    versions.length > 0 &&
    versions.every((known) => {
      const parsed = parseVersion(known);
      return parsed !== undefined && compare(parsed, wanted) < 0;
    })
  );
}

async function cancelOlderReview(
  session: Readonly<Session>,
  item: Readonly<ChromeItem>,
): Promise<boolean> {
  const review = item.submitted;
  if (review?.state !== "PENDING_REVIEW") return false;
  if (!isOlder(review.versions, session.version)) {
    throw new ReleaseError(
      `${CHROME}: a review of ${review.versions.join(", ") || "an unknown version"} is pending, which is not known to be older than ${session.version}; nothing was cancelled or uploaded`,
    );
  }
  await sent(postCall(session, "cancelSubmission"));
  return true;
}

function awaitUpload(session: Readonly<Session>): Promise<Polled<ChromeItem>> {
  return poll(
    Date.now() + UPLOAD_WAIT_MS,
    (left) => read(session, left),
    (item) => item.lastUpload !== "IN_PROGRESS",
  );
}

async function waitForUpload(session: Readonly<Session>): Promise<void> {
  const polled = await awaitUpload(session);
  const state = polled.value.lastUpload;
  if (state !== "SUCCEEDED") {
    throw new ReleaseError(
      polled.settled
        ? `the upload ended as ${state ?? "no state"}, so nothing was published`
        : `the upload was still IN_PROGRESS when the ${String(UPLOAD_WAIT_MS / 1000)} s wait ended`,
    );
  }
}

async function upload(session: Readonly<Session>): Promise<void> {
  const call = uploadCall(session);
  const answer = await attempted(call);
  if (!answer.ok) throw refusal(call, answer);
  const stored = UploadSchema.parse(JSON.parse(answer.text));
  if (stored.uploadState === "IN_PROGRESS") return waitForUpload(session);
  if (stored.uploadState !== "SUCCEEDED") {
    throw new ReleaseError(`the upload answered ${stored.uploadState}`);
  }
  if (stored.crxVersion !== session.version) {
    throw new ReleaseError(
      `the store read version ${stored.crxVersion ?? "none"} in the uploaded package, not ${session.version}, so nothing was published`,
    );
  }
}

async function publish(session: Readonly<Session>): Promise<string> {
  const answer = PublishSchema.parse(JSON.parse(await sent(postCall(session, "publish"))));
  for (const warning of answer.warningInfo?.warnings ?? []) {
    say(`warning ${warning.reason}: ${warning.description}`);
  }
  if (!isHoldingState(answer.state)) {
    throw new ReleaseError(`the publish call answered the state ${answer.state}`);
  }
  return answer.state;
}

async function stepOrRecover<T>(version: string, step: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ReleaseError(
      `${CHROME}: ${step} failed: ${reason}. A draft of ${version} may exist in the store. ${dashboard(version)}`,
      { cause: error },
    );
  }
}

export async function publishChromeCrx(
  access: Readonly<StoreAccess>,
  crx: string,
  version: string,
  previous: string | undefined,
): Promise<void> {
  const session = {
    access,
    authorization: await chromeAuthorization(access.chromeSignIn, "write"),
    version,
    crx,
  };
  const first = await read(session);
  if (holdsVersion(first, version)) {
    say(`already holds ${version}, so nothing was uploaded`);
    return;
  }
  refuseDraft(first, version, previous);
  const cancelled = await cancelOlderReview(session, first);
  const latest = await read(session);
  if (holdsVersion(latest, version)) {
    say(`already holds ${version}, so nothing was uploaded`);
    return;
  }
  if (cancelled) say("cancelled the pending review of an older version");
  const state = await stepOrRecover(version, "the upload", () => upload(session)).then(() =>
    stepOrRecover(version, "the submission", () => publish(session)),
  );
  const polled = await poll(
    Date.now() + RECONCILE_WAIT_MS,
    (left) => read(session, left),
    (item) => holdsVersion(item, version),
  );
  if (!polled.settled) {
    throw new ReleaseError(
      `${CHROME}: the publish call answered ${state}, but when the ${String(RECONCILE_WAIT_MS / 1000)} s wait ended the store shows ${describe(polled.value)} and no submitted or published revision of ${version}. ${dashboard(version)}`,
    );
  }
  say(`${basename(crx)} uploaded and submitted; the store shows ${describe(polled.value)}`);
}

async function settleUpload(
  session: Readonly<Session>,
  answer: Readonly<StoreAnswer>,
): Promise<RefusalResult> {
  const polled = await awaitUpload(session);
  const state = polled.value.lastUpload ?? "no state";
  const later = polled.settled
    ? `the upload then read ${state}`
    : `the upload was still IN_PROGRESS when the ${String(UPLOAD_WAIT_MS / 1000)} s wait ended`;
  return {
    outcome: polled.settled && state === "SUCCEEDED" ? "accepted" : "inconclusive",
    detail: `${shown(answer)}; ${later}, and fetchStatus gives no reason for it`,
  };
}

export async function probeChromeRefusal(
  access: Readonly<StoreAccess>,
  crx: string,
  version: string,
): Promise<RefusalResult> {
  const session = {
    access,
    authorization: await chromeAuthorization(access.chromeSignIn, "write"),
    version,
    crx,
  };
  const item = await read(session);
  if (!holdsVersion(item, version)) {
    throw new ReleaseError(
      `${CHROME}: the store does not hold ${version} (${describe(item)}), and the refusal check needs a version the store already holds; nothing was uploaded`,
    );
  }
  const answer = await attempted(uploadCall(session));
  return judgeUpload(answer) ?? settleUpload(session, answer);
}
