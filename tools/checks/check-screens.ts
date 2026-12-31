import { mkdirSync } from "node:fs";
import { join } from "node:path";

import type { Page } from "@playwright/test";
import axe from "axe-core";
import { z } from "zod";

import { itemPath } from "../../src/core/contract/item-path.ts";
import { SETTING_IDS, settingPath } from "../../web/src/base/address.ts";
import { PAGE, PAGE_NAMES, RESET_PAGE } from "../../web/src/base/pages.ts";
import type { PageName } from "../../web/src/base/pages.ts";
import { SETTING_TITLES } from "../../web/src/base/settings-text.ts";
import { BOX, EMPTY_LIBRARY } from "../../web/src/base/text.ts";
import { REPOSITORY_ROOT } from "../repository.ts";
import { seedHardItems } from "../sample-instance/hard-items.ts";
import { startInstance } from "../sample-instance/instance.ts";
import type { Instance } from "../sample-instance/instance.ts";
import { launchRig } from "../sample-instance/rig.ts";
import type { Rig } from "../sample-instance/rig.ts";
import { buildApp, inScratch } from "../sample-instance/scratch.ts";
import { seedTidying } from "../sample-instance/seed-tidying.ts";
import { seedWaitingLinks } from "../sample-instance/seed-waiting-links.ts";
import { seeded } from "../sample-instance/seeded.ts";
import { browserCookie, cookieOf } from "../sample-instance/signed-in-page.ts";
import { measure } from "../screenshots/measure.ts";

type Landmark = readonly [role: Parameters<Page["getByRole"]>[0], name: string];

interface Screen {
  readonly path: string;
  readonly shows: Landmark;
  readonly base: string;
  readonly cookie?: ReturnType<typeof browserCookie>;
}

const VIEWS = [
  { width: 360, height: 780, scale: 1, phone: true },
  { width: 1440, height: 900, scale: 1 },
];
const AT_ONCE = 8;
const SHOWS = {
  library: ["textbox", BOX.label],
  highlights: ["heading", PAGE.highlights.title],
  settings: ["heading", PAGE.settings.title],
} as const satisfies Readonly<Record<PageName, Landmark>>;

function screensOf(
  full: Instance,
  empty: Instance,
  items: ReadonlyArray<number>,
): ReadonlyArray<Screen> {
  const on = (path: string, shows: Landmark, instance: Instance = full): Screen => ({
    path,
    shows,
    base: instance.base,
    cookie: browserCookie(cookieOf(instance)),
  });

  return [
    ...PAGE_NAMES.map((name) => on(PAGE[name].path, SHOWS[name])),
    ...SETTING_IDS.map((id) => on(settingPath(id), ["region", SETTING_TITLES[id]])),
    ...items.map((id) => on(itemPath(id), ["textbox", "Note"])),
    on(PAGE.library.path, ["heading", EMPTY_LIBRARY], empty),
    { base: full.base, path: PAGE.library.path, shows: ["textbox", "Owner key"] },
    { base: full.base, path: RESET_PAGE.path, shows: ["form", "Reset owner key"] },
  ];
}

const FAULTS = `axe.run({ resultTypes: ["violations"] }).then(({ violations }) => violations.flatMap(({ id, nodes }) =>
  nodes.slice(0, 3).map(({ target }) => \`axe \${id} at \${target}\`)))`;

async function axeFaults(page: Page): Promise<ReadonlyArray<string>> {
  await page.evaluate(axe.source);

  return z.array(z.string()).parse(await page.evaluate<unknown>(FAULTS));
}

async function look(
  page: Page,
  { base, path, shows: [role, name] }: Screen,
): Promise<Array<string>> {
  const problems: Array<string> = [];

  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("console", (line) => {
    if (line.type() === "error") problems.push(line.text());
  });

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(new URL(path, base).href);

  try {
    await page.getByRole(role, { name, exact: true }).first().waitFor();
    await page.waitForLoadState("networkidle");
  } catch {
    problems.push(`shows no ${role} named ${name}`);
  }

  const { sideways } = await page.evaluate(measure, { target: 0, text: 0, nearEdge: 0 });

  return [
    ...problems,
    ...sideways.slice(0, 3).map((what) => `scrolls sideways at ${what}`),
    ...(await axeFaults(page)),
  ];
}

async function visit(rig: Rig, screen: Screen): Promise<ReadonlyArray<string>> {
  const { cookie, path } = screen;
  const found: Array<string> = [];

  for (const view of VIEWS) {
    const problems = await rig.inContext(view, async (context) => {
      if (cookie !== undefined) await context.addCookies([cookie]);

      return look(await context.newPage(), screen);
    });

    found.push(...problems.map((problem) => `${path} at ${String(view.width)}px: ${problem}`));
  }

  return found;
}

buildApp(REPOSITORY_ROOT);

await inScratch("threadsift-screens-", async (scratch, held) => {
  const emptyFolder = join(scratch, "empty");

  mkdirSync(emptyFolder);

  const { rig } = held.own(await launchRig(scratch), "browser", (launched) => launched.close());
  const [{ ids, instance }, empty] = await Promise.all([
    seeded(REPOSITORY_ROOT, rig, held),
    startInstance(REPOSITORY_ROOT, emptyFolder, held),
  ]);
  const hard = await seedHardItems(instance);

  seedWaitingLinks(instance);
  seedTidying(instance);

  const screens = screensOf(instance, empty, Object.values({ ...ids, ...hard }));
  const problems: Array<string> = [];

  const waiting = [...screens];

  const work = async (): Promise<void> => {
    const next = waiting.shift();

    if (next === undefined) return;

    problems.push(...(await visit(rig, next)));
    await work();
  };

  await Promise.all(Array.from({ length: AT_ONCE }, work));

  for (const problem of problems) console.error(problem);

  console.log(`${String(screens.length)} screens opened, ${String(problems.length)} problems`);
  process.exitCode = problems.length > 0 ? 1 : 0;
});
