import { spawn } from "node:child_process";
import { appendFileSync, existsSync } from "node:fs";
import { parseArgs } from "node:util";

import {
  type RefusalOutcome,
  probeChromeRefusal,
  publishChromeCrx,
} from "./extension-chrome-upload.ts";
import { verifyCrx } from "./extension-crx-verify.ts";
import {
  EXTENSION,
  ROOT,
  type Release,
  STORE_FILES,
  crxFile,
  extensionRelease,
  storeFile,
} from "./extension-files.ts";
import { ACCESS_NAMES, type StoreAccess, storeAccess } from "./extension-store-access.ts";
import {
  CHROME,
  type Expected,
  type Store,
  type StoreRead,
  STORES,
  readStores,
  reportStores,
} from "./extension-store-status.ts";
import { git, remoteTags } from "./release-git.ts";
import { ReleaseError, TAG_PREFIX, newest, parseVersion, tagOf } from "./release-versions.ts";

const USAGE =
  "usage: node tools/extension-stores.ts submit --dry-run | submit v<X.Y.Z> | refusal-check | status [v<X.Y.Z>]";
const SIGNING_KEY_NAME = "CHROME_CRX_SIGNING_KEY";
const OTHER_STORES = /^(?:CHROME|EDGE|OPERA)_/u;
const DAY_MS = 86_400_000;

function stableVersion(tag: string): string {
  const version = tag.startsWith(TAG_PREFIX) ? tag.slice(TAG_PREFIX.length) : "";
  const parsed = parseVersion(version);
  if (parsed === undefined || parsed.rc !== undefined) {
    throw new ReleaseError(
      `${JSON.stringify(tag)} is not a stable release tag v<X.Y.Z>; a release candidate never reaches a store`,
    );
  }
  return version;
}

function tagged(tag: string): Expected {
  const version = stableVersion(tag);
  const created = git("for-each-ref", "--format=%(creatordate:unix)", `refs/tags/${tag}`);
  if (created === "") {
    throw new ReleaseError(`the clone holds no tag ${tag}; fetch the tags first`);
  }
  return {
    version,
    tag: { name: tag, days: Math.floor((Date.now() - Number(created) * 1000) / DAY_MS) },
  };
}

function expectedOf(release: Readonly<Release>, tag: string | undefined): Expected {
  return tag === undefined ? { version: release.version, tag: undefined } : tagged(tag);
}

function refuseUpload(tag: string, release: Readonly<Release>): void {
  const event = process.env["GITHUB_EVENT_NAME"];
  const ref = process.env["GITHUB_REF"];
  if (event !== "push" || ref !== `refs/tags/${tag}`) {
    throw new ReleaseError(
      `a real upload runs only in the release workflow's run for the pushed tag, and this run is ${event ?? "no workflow run"} on ${ref ?? "no ref"}; start the workflow by hand with dry_run for a sign-in check`,
    );
  }
  if (release.version !== stableVersion(tag)) {
    throw new ReleaseError(
      `${EXTENSION}/package.json carries ${release.version}, but the tag is ${tag}; a store gets only the version of the tag`,
    );
  }
  const latest = newest(
    remoteTags()
      .map((other) => other.version)
      .filter((version) => version.rc === undefined),
  );
  if (latest !== undefined && tagOf(latest) !== tag) {
    throw new ReleaseError(
      `${tag} is not the newest stable tag on origin, ${tagOf(latest)} is, and a store refuses a version below the one it holds`,
    );
  }
}

function checkStoreFiles(release: Readonly<Release>): void {
  const missing = STORE_FILES.map((kind) => storeFile(release, kind)).filter(
    (file) => !existsSync(file),
  );
  if (missing.length > 0) {
    throw new ReleaseError(
      `the store files are missing, so run pnpm run package:extension first: ${missing.join(", ")}`,
    );
  }
}

function zipEntries(
  release: Readonly<Release>,
  store: Store,
): readonly (readonly [string, string])[] {
  return store === "Chrome Web Store"
    ? [["CHROME_ZIP", storeFile(release, "chrome")]]
    : [
        ["FIREFOX_ZIP", storeFile(release, "firefox")],
        ["FIREFOX_SOURCES_ZIP", storeFile(release, "sources")],
      ];
}

function submitEnv(
  access: Readonly<StoreAccess>,
  zips: Readonly<Record<string, string>>,
  dryRun: boolean,
) {
  const unusedChrome = new Set<string>(
    access.chromeSignIn.kind === "token"
      ? [ACCESS_NAMES.chromeEmail, ACCESS_NAMES.chromeKey]
      : [ACCESS_NAMES.chromeToken],
  );
  const kept = Object.entries(process.env).filter(([name]) =>
    dryRun ? !unusedChrome.has(name) : !OTHER_STORES.test(name),
  );
  return {
    ...Object.fromEntries(kept),
    ...zips,
    CHROME_API_VERSION: "v2",
    DRY_RUN: String(dryRun),
  };
}

function storesToSubmit(reads: readonly StoreRead[]): readonly Store[] {
  const failed = reads.flatMap((read) =>
    read.kind === "failed" ? [`${read.store}: ${read.error}`] : [],
  );
  if (failed.length > 0) {
    throw new ReleaseError(
      `the upload needs each store's state first, to leave out a store that already holds the version; rerun the job: ${failed.join("; ")}`,
    );
  }
  return reads.flatMap((read) =>
    read.kind === "read" && !read.state.holds ? [read.state.store] : [],
  );
}

function runSubmit(env: Readonly<Record<string, string>>, dryRun: boolean): Promise<string> {
  return new Promise((resolve) => {
    const child = spawn("pnpm", ["--dir", EXTENSION, "exec", "wxt", "submit"], {
      cwd: ROOT,
      env,
      stdio: "inherit",
    });
    const note = dryRun ? " in a dry run, which uploads nothing" : "";
    child.once("error", (error) => {
      resolve(`wxt submit ${error.message}${note}`);
    });
    child.once("close", (code) => {
      resolve(code === 0 ? "" : `wxt submit exited ${String(code)}${note}`);
    });
  });
}

async function chromeFailure(
  access: Readonly<StoreAccess>,
  release: Readonly<Release>,
): Promise<string> {
  try {
    await publishChromeCrx(access, crxFile(release), release.version);
    return "";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function checkSignedPackage(release: Readonly<Release>): void {
  if (!existsSync(crxFile(release))) {
    throw new ReleaseError(
      "the signed Chrome package is missing, so the signing step must run before this one",
    );
  }
  verifyCrx(release);
}

function refuseSigningKey(): void {
  if (process.env[SIGNING_KEY_NAME] !== undefined) {
    throw new ReleaseError(
      `${SIGNING_KEY_NAME} is set in this step's environment; only the signing step may hold it`,
    );
  }
}

async function submit(tag: string | undefined): Promise<boolean> {
  const release = extensionRelease();
  const dryRun = tag === undefined;
  if (tag !== undefined) refuseUpload(tag, release);
  checkStoreFiles(release);
  checkSignedPackage(release);
  const access = storeAccess();
  const expected = expectedOf(release, tag);
  const stores = dryRun ? STORES : storesToSubmit(await readStores(access, expected));
  if (stores.length === 0) {
    process.stdout.write(`both stores already hold ${expected.version}, so nothing is uploaded\n`);
  }
  const viaWxt = dryRun ? stores : stores.filter((store) => store !== CHROME);
  const zips = Object.fromEntries(
    STORES.flatMap((store) =>
      zipEntries(release, store).map(([name, file]) => [name, viaWxt.includes(store) ? file : ""]),
    ),
  );
  const failures = (
    await Promise.all([
      !dryRun && stores.includes(CHROME) ? chromeFailure(access, release) : "",
      viaWxt.length > 0 ? runSubmit(submitEnv(access, zips, dryRun), dryRun) : "",
    ])
  ).filter((failure) => failure !== "");
  const reads = await readStores(access, expected);
  const healthy = reportStores(reads, expected);
  const missing = reads.flatMap((read) =>
    !dryRun && (read.kind === "failed" || !read.state.holds)
      ? [
          `${read.kind === "failed" ? read.store : read.state.store} does not show ${expected.version} as submitted or published`,
        ]
      : [],
  );
  if (failures.length + missing.length > 0) {
    const failure = [...failures, ...missing].join("; ");
    throw new ReleaseError(
      healthy ? failure : `${failure}; the table also shows a store problem or a failed read`,
    );
  }
  return healthy;
}

const REFUSAL_REPORTS = {
  "refused-for-version": (version, detail) =>
    `PASS: the store refused the upload of ${version}, which it already holds, for its version (${detail}).`,
  "refused-for-signature": (version, detail) =>
    `FAIL: the store refused the upload of ${version} for its signature or key (${detail}). Check that the opted-in public key is the committed one.`,
  inconclusive: (version, detail) =>
    `INCONCLUSIVE: the store refused the upload of ${version}, but its answer does not settle it: it names no version, or it is an authorization error (${detail}). The claim that the store refuses a duplicate version stays open.`,
  accepted: (version, detail) =>
    `FAIL: the store accepted a package of ${version}, which it already holds (${detail}). A draft of ${version} may exist: open the Package tab of the item in the Chrome Developer Dashboard and discard it if it is not the published version.`,
} satisfies Record<RefusalOutcome, (version: string, detail: string) => string>;

async function refusalCheck(): Promise<boolean> {
  const release = extensionRelease();
  if (
    process.env["GITHUB_EVENT_NAME"] !== "workflow_dispatch" ||
    process.env["GITHUB_REF"] !== "refs/heads/main"
  ) {
    throw new ReleaseError(
      "the refusal check runs only in the release workflow's manual run on main",
    );
  }
  checkStoreFiles(release);
  checkSignedPackage(release);
  const result = await probeChromeRefusal(storeAccess(), crxFile(release), release.version);
  const text = `${REFUSAL_REPORTS[result.outcome](release.version, result.detail)}\n`;
  process.stdout.write(text);
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (summary !== undefined && summary !== "") appendFileSync(summary, `${text}\n`);
  return result.outcome === "refused-for-version";
}

async function main(): Promise<boolean> {
  const { values, positionals } = parseArgs({
    options: { "dry-run": { type: "boolean", default: false } },
    allowPositionals: true,
  });
  const [command, tag, ...rest] = positionals;
  const dryRun = values["dry-run"];
  refuseSigningKey();
  if (rest.length === 0 && command === "refusal-check" && tag === undefined && !dryRun) {
    return refusalCheck();
  }
  if (rest.length === 0 && command === "submit" && dryRun === (tag === undefined)) {
    return submit(tag);
  }
  if (rest.length === 0 && command === "status" && !dryRun) {
    const expected = expectedOf(extensionRelease(), tag);
    return reportStores(await readStores(storeAccess(), expected), expected);
  }
  throw new ReleaseError(USAGE);
}

try {
  if (!(await main())) process.exitCode = 1;
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
