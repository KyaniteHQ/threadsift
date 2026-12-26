import { choose, DEFAULTS } from "../../design/system/settings.ts";
import { COMMENTS_TITLE } from "../../src/core/contract/reader-text.ts";
import type { Instance } from "../sample-instance/instance.ts";
import { SCALE } from "../sample-instance/rig.ts";
import type { Rig } from "../sample-instance/rig.ts";
import type { Ids } from "../sample-instance/seed-types.ts";
import { onSignedInPage } from "../sample-instance/signed-in-page.ts";
import type { Shot } from "./views.ts";

async function stoppedMoving(element: Element): Promise<void> {
  const STILL_FRAMES = 10;
  const nextFrame = () =>
    new Promise<number>((resolve) => {
      requestAnimationFrame(() => {
        resolve(element.getBoundingClientRect().top);
      });
    });
  const settle = async (last: number, still: number): Promise<void> => {
    if (still >= STILL_FRAMES) return;
    const top = await nextFrame();

    await settle(top, top === last ? still + 1 : 0);
  };

  await settle(Number.NaN, 0);
}

export async function capture(
  rig: Readonly<Rig>,
  instance: Readonly<Instance>,
  ids: Ids,
  shot: Readonly<Shot>,
  file: string,
): Promise<void> {
  await onSignedInPage(
    rig,
    instance,
    { width: shot.width, height: shot.height, scale: SCALE, phone: shot.phone },
    { ...choose(DEFAULTS, "style", shot.style), theme: shot.theme },
    async ({ page, settled }) => {
      await page.goto(`${instance.base}${shot.path(ids)}`);
      await settled();
      if (shot.jumpToComments) {
        await page.getByRole("button", { name: COMMENTS_TITLE, exact: true }).click();
        await page.locator(".rd-comments h3").evaluate(stoppedMoving);
        await settled();
      }
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      });
      await page.screenshot({ path: file });
    },
  );
}
