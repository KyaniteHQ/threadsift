import { sequence } from "../sample-instance/sequence.ts";
import type { SignOut } from "./act-press.ts";
import { findingAt, inject, load, onScreen, open, rest, subjects } from "./act-stage.ts";
import type { Crew, Stage } from "./act-stage.ts";
import type { WalkScreen } from "./walk-screens.ts";
import type { Finding } from "./walk-visit.ts";

const SIGNS_OUT = "/api/logout";
const ITEM = /^\/items\/\d+$/u;
const TYPED = "a private line typed before sign-out";

function kept(stage: Stage, markers: ReadonlyArray<string>): Promise<ReadonlyArray<string>> {
  return stage.visit.page.evaluate((wanted) => window.actCheck.stored(wanted), markers);
}

const READ_ON = { x: 900, y: 500 };
const SCROLLS = [400, 400, 400];
const PASSAGE = 24;

async function typeSomething(stage: Stage): Promise<ReadonlyArray<string>> {
  const { page } = stage.visit;

  await open(stage);

  const text = await page.locator(".app").first().innerText();

  await page.mouse.move(READ_ON.x, READ_ON.y);
  await sequence(SCROLLS, async (distance) => {
    await page.mouse.wheel(0, distance);
    await rest(stage);
  });

  const note = page.locator(".app textarea").first();

  if ((await note.count()) > 0) {
    await note.fill(TYPED);
    await rest(stage);
  }

  return [
    TYPED,
    ...new Set(
      text.split("\n").flatMap((line) => (line.length >= PASSAGE ? [line.slice(0, PASSAGE)] : [])),
    ),
  ];
}

const hasLeft = ({ writes }: Stage) => writes.some(({ path }) => path.startsWith(SIGNS_OUT));

async function pressKeys(stage: Stage, chain: ReadonlyArray<string>): Promise<void> {
  await sequence(chain, async (key) => {
    await stage.visit.page.evaluate((wanted) => window.actCheck.press(wanted, 1), key);
    await rest(stage);
  });
}

async function signOut(stage: Stage, { chain, screen }: SignOut): Promise<void> {
  await load(stage, screen.path);
  await inject(stage);
  await rest(stage);
  stage.writes.length = 0;
  await pressKeys(stage, chain);

  if (!hasLeft(stage)) await pressKeys(stage, chain.slice(-1));
}

function signedOutFault(
  crew: Crew,
  item: WalkScreen,
  way: SignOut,
): Promise<ReadonlyArray<Finding>> {
  const at = (what: string) => findingAt(way.screen, "signed-out", what);

  return onScreen(crew, item, async (stage) => {
    const markers = await typeSomething(stage);
    const before = await kept(stage, markers);

    if (before.length === 0) {
      return [at(`the walk finds nothing kept in the browser before it presses ${way.title}`)];
    }

    await signOut(stage, way);

    if (!hasLeft(stage)) {
      return [at(`pressing ${way.title} on a freshly opened screen sends no sign-out`)];
    }

    return (await kept(stage, markers)).map((entry) =>
      at(`after ${way.title} the browser still keeps ${entry}`),
    );
  });
}

export async function signedOutFaults(
  crew: Crew,
  signOuts: ReadonlyArray<SignOut>,
): Promise<ReadonlyArray<Finding>> {
  const item = crew.screens.find(({ path }) => ITEM.test(path));

  if (item === undefined || signOuts.length === 0) {
    return subjects("signed-out", 0, "Item screen and control that signs out");
  }

  const found = await Promise.all(signOuts.map((way) => signedOutFault(crew, item, way)));

  return found.flat();
}
