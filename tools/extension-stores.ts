import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";

import { CHROME } from "./extension-chrome-item.ts";
import { publishChromeCrx } from "./extension-chrome-upload.ts";
import { verifyCrx } from "./extension-crx-verify.ts";
import {
  EXTENSION,
  ROOT,
  STORE_FILES,
  crxFile,
  extensionRelease,
  messageOf,
  storeFile,
  toRunFile,
} from "./extension-files.ts";
import type { Release } from "./extension-files.ts";
import { ACCESS_NAMES, storeAccess } from "./extension-store-access.ts";
import type { StoreAccess } from "./extension-store-access.ts";
import { STORES, readStores, reportStores } from "./extension-store-status.ts";
import type { Expected, Store, StoreRead } from "./extension-store-status.ts";
import { newestStableTag, stableVersion, supersedingTag, tagged } from "./extension-store-tags.ts";
import { ReleaseError, parseVersion } from "./release-versions.ts";

const USAGE =
  "usage: node tools/extension-stores.ts submit --dry-run | submit v<X.Y.Z> | submit <X.Y.Z> | superseded v<X.Y.Z> | status [v<X.Y.Z>] | newest";
const SIGNING_KEY_NAME = "CHROME_CRX_SIGNING_KEY";
const MAIN_REF = "refs/heads/main";
const OTHER_STORES = /^(?:CHROME|EDGE|OPERA)_/u;

function expectedOf(release: Readonly<Release>, tag: string | undefined): Expected {
  return tag === undefined ? { version: release.version, tag: undefined } : tagged(tag);
}

function refuseUpload(tag: string, release: Readonly<Release>): void {
  const event = process.env["GITHUB_EVENT_NAME"];
  const ref = process.env["GITHUB_REF"];
  if (event !== "push" || ref !== `refs/tags/${tag}`) {
    throw new ReleaseError(
      `a real upload runs only in the release workflow's run for the pushed tag, and this run is ${event ?? "no workflow run"} on ${ref ?? "no ref"}; start the workflow by hand with dry_run for a sign-in check, or with extension_version to submit the Extension alone`,
    );
  }
  if (release.version !== stableVersion(tag)) {
    throw new ReleaseError(
      `${EXTENSION}/package.json carries ${release.version}, but the tag is ${tag}; a store gets only the version of the tag`,
    );
  }
  const latest = newestStableTag();
  if (latest !== undefined && latest !== tag) {
    throw new ReleaseError(
      `${tag} is not the newest stable tag on origin, ${latest} is, and a store refuses a version below the one it holds`,
    );
  }
}

function refuseUploadAlone(version: string, release: Readonly<Release>): void {
  const event = process.env["GITHUB_EVENT_NAME"];
  const ref = process.env["GITHUB_REF"];
  if (event !== "workflow_dispatch" || ref !== MAIN_REF) {
    throw new ReleaseError(
      `an upload of the Extension alone runs only in a manual run of the release workflow on main, and this run is ${event ?? "no workflow run"} on ${ref ?? "no ref"}`,
    );
  }
  if (release.version !== version) {
    throw new ReleaseError(
      `${EXTENSION}/package.json carries ${release.version}, but the run asks for ${version}`,
    );
  }
  if (parseVersion(version)?.rc !== undefined) {
    throw new ReleaseError(`${version} is a release candidate, which never reaches a store`);
  }
  const latest = newestStableTag();
  if (latest !== undefined) {
    throw new ReleaseError(
      `the Extension goes to the stores alone only before the first stable release, and ${latest} exists; release a new version of everything instead`,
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
): ReadonlyArray<readonly [string, string]> {
  return store === CHROME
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

function storesToSubmit(reads: ReadonlyArray<StoreRead>): ReadonlyArray<Store> {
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
    return messageOf(error);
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

async function submit(target: string | undefined): Promise<boolean> {
  const release = extensionRelease();
  const dryRun = target === undefined;
  const alone = target !== undefined && parseVersion(target) !== undefined;
  const tag = alone ? undefined : target;
  if (alone) refuseUploadAlone(target, release);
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

function reportNewest(): void {
  const tag = newestStableTag();
  const text = `Newest stable release tag: ${tag ?? "none, so no store holds a release of this workflow yet"}\n`;
  process.stdout.write(text);
  toRunFile("GITHUB_STEP_SUMMARY", text);
  toRunFile("GITHUB_OUTPUT", `tag=${tag ?? ""}\n`);
}

function reportSuperseded(tag: string): void {
  const newer = supersedingTag(tag);
  toRunFile("GITHUB_OUTPUT", `superseded=${String(newer !== undefined)}\n`);
  if (newer === undefined) return;
  const text = `${tag} is no longer the newest stable tag on origin, ${newer} is, so this run uploaded nothing to a store\n`;
  process.stdout.write(text);
  toRunFile("GITHUB_STEP_SUMMARY", text);
}

async function main(): Promise<boolean> {
  const { values, positionals } = parseArgs({
    options: { "dry-run": { type: "boolean", default: false } },
    allowPositionals: true,
  });
  const [command, tag, ...rest] = positionals;
  const dryRun = values["dry-run"];
  refuseSigningKey();
  if (rest.length === 0 && command === "submit" && dryRun === (tag === undefined)) {
    return submit(tag);
  }
  if (rest.length === 0 && command === "status" && !dryRun) {
    const expected = expectedOf(extensionRelease(), tag);
    return reportStores(await readStores(storeAccess(), expected), expected);
  }
  if (rest.length === 0 && command === "superseded" && tag !== undefined && !dryRun) {
    reportSuperseded(tag);
    return true;
  }
  if (rest.length === 0 && command === "newest" && tag === undefined && !dryRun) {
    reportNewest();
    return true;
  }
  throw new ReleaseError(USAGE);
}

try {
  if (!(await main())) process.exitCode = 1;
} catch (error) {
  process.stderr.write(`${messageOf(error)}\n`);
  process.exitCode = 1;
}
