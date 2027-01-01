import { join } from "node:path";

import { chromium, errors } from "@playwright/test";
import type { BrowserContext, Worker } from "@playwright/test";

import { TEXT } from "../extension/lib/text.ts";
import { bestEffort, logFailure } from "../src/core/kernel/failure-log.ts";
import { ManifestSchema, messageOf } from "./extension-files.ts";
import type { Resources } from "./sample-instance/resources.ts";

export const STEP_MS = 30_000;

const WORKER_START_MS = 15_000;
const PAGE_DRAW_MS = 10_000;

const PAGES = [
  { file: "options.html", role: "button", name: TEXT.saveSettings },
  { file: "popup.html", role: "heading", name: "Threadsift" },
] as const;

class ChromeCheckFailed extends Error {}

interface ExtensionBrowser {
  readonly context: BrowserContext;
  readonly close: () => Promise<void>;
}

export async function within<Result>(
  step: string,
  work: () => Promise<Result>,
  ms = STEP_MS,
): Promise<Result> {
  const late = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    late.reject(new ChromeCheckFailed(`${step} took longer than ${String(ms)} ms`));
  }, ms);

  try {
    return await Promise.race([work(), late.promise]);
  } finally {
    clearTimeout(timer);
  }
}

async function browserProcess(context: Readonly<Pick<BrowserContext, "browser">>): Promise<number> {
  const browser = context.browser();

  if (browser === null) throw new ChromeCheckFailed("Playwright named no browser for the profile");

  const session = await browser.newBrowserCDPSession();
  const { processInfo } = await session.send("SystemInfo.getProcessInfo");

  await session.detach();

  const main = processInfo.find(({ type }) => type === "browser");

  if (main === undefined) throw new ChromeCheckFailed("Chromium listed no browser process");

  return main.id;
}

function killGroup(pid: number): void {
  try {
    process.kill(-pid, "SIGKILL");
  } catch (cause) {
    logFailure("chromium-not-killed", {}, cause);
  }
}

async function closeOrKill(
  context: Readonly<Pick<BrowserContext, "close">>,
  pid: number,
): Promise<void> {
  try {
    await within("Closing Chromium", () => context.close());
  } catch (error) {
    killGroup(pid);
    const reason = messageOf(error);

    throw new ChromeCheckFailed(`${reason}, so its processes were killed`, { cause: error });
  }
}

export async function stopWorker(
  context: Readonly<Pick<BrowserContext, "browser">>,
  url: string,
): Promise<void> {
  const session = await context.browser()?.newBrowserCDPSession();

  if (session === undefined) throw new ChromeCheckFailed("Playwright named no browser");

  const { targetInfos } = await session.send("Target.getTargets");
  const worker = targetInfos.find((target) => target.url === url);

  if (worker === undefined) throw new ChromeCheckFailed("Chromium listed no background worker");

  await session.send("Target.closeTarget", { targetId: worker.targetId });
  await session.detach();
}

function closer(
  context: Readonly<Pick<BrowserContext, "close">>,
  pid: number,
): () => Promise<void> {
  let closing: Promise<void> | undefined;

  return () => {
    closing ??= closeOrKill(context, pid);

    return closing;
  };
}

export async function startedWorker(
  context: Readonly<Pick<BrowserContext, "serviceWorkers" | "waitForEvent">>,
): Promise<Worker> {
  return (
    context.serviceWorkers()[0] ??
    (await context.waitForEvent("serviceworker", { timeout: WORKER_START_MS }))
  );
}

export async function launchWithExtension(
  folder: string,
  profile: string,
  loopbackNames: ReadonlyArray<string> = [],
): Promise<ExtensionBrowser> {
  const rules = [
    ...loopbackNames.map((name) => `MAP ${name} 127.0.0.1`),
    "MAP * ^NOTFOUND",
    "EXCLUDE 127.0.0.1",
  ];

  const context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    timeout: STEP_MS,
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
    args: [
      `--disable-extensions-except=${folder}`,
      `--load-extension=${folder}`,
      `--host-resolver-rules=${rules.join(", ")}`,
    ],
  });

  context.setDefaultTimeout(STEP_MS);
  context.setDefaultNavigationTimeout(STEP_MS);

  try {
    const pid = await within("Finding Chromium's process", () => browserProcess(context));

    return { context, close: closer(context, pid) };
  } catch (error) {
    await bestEffort({ event: "extension-check-chromium-not-closed", fields: {} }, () =>
      within("Closing Chromium", () => context.close()),
    );
    throw error;
  }
}

async function pageProblems(
  context: Readonly<Pick<BrowserContext, "newPage">>,
  worker: Readonly<Pick<Worker, "url">>,
  { file, role, name }: (typeof PAGES)[number],
): Promise<ReadonlyArray<string>> {
  const tab = await within(`Opening ${file}`, () => context.newPage());
  const found: Array<string> = [];

  tab.on("pageerror", (error) => found.push(`${file} threw ${error.message}`));
  tab.on("requestfailed", (request) => found.push(`${file} could not load ${request.url()}`));
  await tab.goto(new URL(file, worker.url()).href, { waitUntil: "load" });

  const drawn = await tab
    .getByRole(role, { name, exact: true })
    .waitFor({ timeout: PAGE_DRAW_MS })
    .then(() => true)
    .catch((error: unknown) => {
      if (error instanceof errors.TimeoutError) return false;

      throw error;
    });

  if (!drawn) found.push(`${file} drew no ${role} named "${name}"`);

  await within(`Closing ${file}`, () => tab.close());

  return found;
}

export async function loadInChromium(
  folder: string,
  version: string,
  work: string,
  held: Readonly<Resources>,
): Promise<void> {
  const browser = held.own(
    await launchWithExtension(folder, join(work, "chromium-profile")),
    "Chromium",
    (owned) => owned.close(),
  );
  const worker = await startedWorker(browser.context);
  const loaded = ManifestSchema.parse(
    await within("Reading the manifest", () =>
      worker.evaluate<unknown>("chrome.runtime.getManifest()"),
    ),
  ).version;

  if (loaded !== version) {
    throw new ChromeCheckFailed(`Chromium loaded version ${loaded}, not ${version}`);
  }

  const problems = await Promise.all(
    PAGES.map((page) => pageProblems(browser.context, worker, page)),
  );

  if (problems.flat().length > 0) throw new ChromeCheckFailed(problems.flat().join("; "));

  await browser.close();
  process.stdout.write(
    `Chromium loaded the Chrome zip: the worker started, version ${version}, and ${PAGES.map(({ file, role, name }) => `${file} drew its ${role} "${name}"`).join(" and ")}\n`,
  );
}
