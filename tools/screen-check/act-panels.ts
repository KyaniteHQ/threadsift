import { sequence } from "../sample-instance/sequence.ts";
import { findingAt, onScreen, open, rest, subjects } from "./act-stage.ts";
import type { Crew, Stage } from "./act-stage.ts";
import type { WalkScreen } from "./walk-screens.ts";
import type { Finding } from "./walk-visit.ts";

const DESK = { width: 1440, height: 900 };
const NARROW = { width: 390, height: 640 };
const TURNS = [
  [DESK, NARROW],
  [NARROW, DESK],
] as const;

interface Panels {
  readonly claimed: Set<string>;
  resized: number;
}

async function resizeFaults(
  panels: Panels,
  screen: WalkScreen,
  stage: Stage,
  nth: number,
  name: string,
): Promise<ReadonlyArray<Finding>> {
  const found: Array<Finding> = [];
  const { page } = stage.visit;

  await sequence(TURNS, async ([from, to]) => {
    await page.setViewportSize(from);
    await open(stage);
    const opener = await page.evaluate((each) => window.actCheck.openerAt(each), nth);

    if (opener === null) return;

    await page.mouse.click(opener.x, opener.y);
    await rest(stage);

    const focused = await page.evaluate(() => window.actCheck.focusInPanel());

    if (focused === null) return;

    await page.setViewportSize(to);
    await rest(stage);

    const after = await page.evaluate(() => window.actCheck.panelFocus());

    panels.resized += 1;

    if (after === "lost" || after === "out-of-view") {
      found.push(
        findingAt(
          screen,
          "resize-panel",
          `with ${name} open and focus on ${focused}, a window ${String(to.width)}px wide leaves the focus ${after}`,
        ),
      );
    }
  });
  await page.setViewportSize(stage.visit.size);

  return found;
}

export async function panelFaults(crew: Crew): Promise<ReadonlyArray<Finding>> {
  const panels: Panels = { claimed: new Set(), resized: 0 };
  const found = await Promise.all(
    crew.screens.map((screen) =>
      onScreen(crew, screen, async (stage) => {
        await open(stage);

        const names = await stage.visit.page.evaluate(() => window.actCheck.openerNames());
        const own = [...names.entries()].filter(([, name]) => !panels.claimed.has(name));
        const ownFound: Array<Finding> = [];

        for (const [, name] of own) panels.claimed.add(name);

        await sequence(own, async ([nth, name]) => {
          ownFound.push(...(await resizeFaults(panels, screen, stage, nth, name)));
        });

        return ownFound;
      }),
    ),
  );

  return [...found.flat(), ...subjects("resize-panel", panels.resized, "open panel to resize")];
}
