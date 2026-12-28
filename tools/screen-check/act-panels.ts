import { sequence } from "../sample-instance/sequence.ts";
import { findingAt, onScreen, open, rest, subjects } from "./act-stage.ts";
import type { Crew, Stage } from "./act-stage.ts";
import type { Opener } from "./page/act.ts";
import type { WalkScreen } from "./walk-screens.ts";
import type { Finding } from "./walk-visit.ts";

const DESK = { width: 1440, height: 900 };
const NARROW = { width: 390, height: 640 };
const TURNS = [
  [DESK, NARROW],
  [NARROW, DESK],
] as const;

type Size = typeof DESK | typeof NARROW;

interface Panels {
  readonly claimed: Set<string>;
  resized: number;
  widened: number;
}

interface Open {
  readonly screen: WalkScreen;
  readonly stage: Stage;
  readonly opener: Opener;
  readonly from: Size;
  readonly to: Size;
}

async function resize(stage: Stage, size: Size): Promise<void> {
  await stage.visit.page.setViewportSize(size);
  await rest(stage);
}

async function resizeFaults(
  panels: Panels,
  { from, opener, screen, stage, to }: Open,
): Promise<ReadonlyArray<Finding>> {
  const { page } = stage.visit;
  const said = (what: string) => [findingAt(screen, "resize-panel", what)];
  const wide = `a window ${String(from.width)}px wide`;

  await page.setViewportSize(stage.visit.size);
  await open(stage);
  await resize(stage, from);

  const at = await page.evaluate((each) => window.actCheck.openerAt(each), opener);

  if (at === null) return said(`the walk cannot find ${opener.name} again in ${wide}`);

  await page.mouse.click(at.x, at.y);
  await rest(stage);

  const focused = await page.evaluate(() => window.actCheck.focusInPanel());

  if (focused === null) {
    return opener.declaresPanel ? said(`${opener.name} opens no panel to focus in ${wide}`) : [];
  }

  await resize(stage, to);

  const after = await page.evaluate(() => window.actCheck.panelFocus());

  if (to === DESK) panels.widened += 1;
  else panels.resized += 1;

  return after === "lost" || after === "out-of-view"
    ? said(
        `with ${opener.name} open and focus on ${focused}, a window ${String(to.width)}px wide leaves the focus ${after}`,
      )
    : [];
}

async function screenPanels(
  panels: Panels,
  screen: WalkScreen,
  stage: Stage,
): Promise<ReadonlyArray<Finding>> {
  const found: Array<Finding> = [];
  const { page } = stage.visit;

  await open(stage);
  await sequence(TURNS, async ([from, to]) => {
    await resize(stage, from);

    const drawn = await page.evaluate(() => window.actCheck.openersDrawn());
    const own = drawn.filter(({ name }) => !panels.claimed.has(`${String(from.width)} ${name}`));

    for (const { name } of own) panels.claimed.add(`${String(from.width)} ${name}`);

    await sequence(own, async (opener) => {
      found.push(...(await resizeFaults(panels, { from, opener, screen, stage, to })));
    });
    await page.setViewportSize(stage.visit.size);
    await open(stage);
  });

  return found;
}

export async function panelFaults(crew: Crew): Promise<ReadonlyArray<Finding>> {
  const panels: Panels = { claimed: new Set(), resized: 0, widened: 0 };
  const found = await Promise.all(
    crew.screens.map((screen) =>
      onScreen(crew, screen, (stage) => screenPanels(panels, screen, stage)),
    ),
  );

  return [
    ...found.flat(),
    ...subjects("resize-panel", panels.resized, "open panel to narrow"),
    ...subjects("resize-panel", panels.widened, "open panel to widen"),
  ];
}
