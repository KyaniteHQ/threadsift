import { sequence } from "../sample-instance/sequence.ts";
import type { SignOut } from "./act-press.ts";
import { findingAt, inject, load, onScreen, open, rest, subjects } from "./act-stage.ts";
import type { Crew, Stage } from "./act-stage.ts";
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

export async function signedOutFaults(
  crew: Crew,
  signOuts: ReadonlyArray<SignOut>,
): Promise<ReadonlyArray<Finding>> {
  const item = crew.screens.find(({ path }) => ITEM.test(path));
  const [first] = signOuts;

  if (item === undefined || first === undefined) {
    return subjects("signed-out", 0, "Item screen and control that signs out");
  }

  let before = 0;
  let left = 0;
  const found = await onScreen(crew, item, async (stage) => {
    const own: Array<Finding> = [];

    await sequence(signOuts, async (way) => {
      const markers = await typeSomething(stage);

      before += (await kept(stage, markers)).length;
      await signOut(stage, way);
      left += hasLeft(stage) ? 1 : 0;

      if (!hasLeft(stage)) return;

      own.push(
        ...(await kept(stage, markers)).map((entry) =>
          findingAt(way.screen, "signed-out", `after sign-out the browser still keeps ${entry}`),
        ),
      );
    });

    return own;
  });

  return [
    ...found,
    ...subjects("signed-out", before, "text the browser keeps before sign-out"),
    ...subjects("signed-out", left, "control that signs out"),
  ];
}
