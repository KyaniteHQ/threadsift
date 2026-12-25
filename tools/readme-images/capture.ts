import type { Page } from "@playwright/test";

import type { Settings } from "../../design/system/settings-table.ts";
import { choose, DEFAULTS, STORAGE_KEY } from "../../design/system/settings.ts";
import { knownLook } from "../../src/core/contract/look-contract.ts";
import { COMMENTS_TITLE } from "../../src/core/contract/reader-text.ts";
import { HIGHLIGHT_LABEL } from "../../web/src/reader/reader-text.ts";
import type { Instance } from "./instance.ts";
import { HIGHLIGHTS } from "./library-articles.ts";
import { SCALE } from "./rig.ts";
import type { Rig, View } from "./rig.ts";
import type { Ids } from "./seed-types.ts";
import { sequence } from "./sequence.ts";
import type { Shot } from "./views.ts";

function cookieOf(instance: Readonly<Instance>) {
  const at = instance.cookie.indexOf("=");

  return {
    name: instance.cookie.slice(0, at),
    value: instance.cookie.slice(at + 1),
    domain: "127.0.0.1",
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "Lax" as const,
  };
}

function withoutScrollbarRoom(): void {
  const sheet = new CSSStyleSheet();

  sheet.replaceSync("* { scrollbar-gutter: auto !important; }");
  document.adoptedStyleSheets = [sheet];
}

async function animationsDone(): Promise<void> {
  await Promise.all(
    document
      .getAnimations()
      .filter(
        (animation) =>
          animation.timeline === document.timeline &&
          animation.effect?.getComputedTiming().endTime !== Infinity,
      )
      .map((animation) => animation.finished),
  );
  await new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(resolve);
    });
  });
}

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

export interface SignedInPage {
  readonly page: Readonly<
    Pick<Page, "evaluate" | "getByRole" | "getByText" | "goto" | "locator" | "screenshot">
  >;
  readonly settled: () => Promise<void>;
}

export async function onSignedInPage<Result>(
  rig: Readonly<Rig>,
  instance: Readonly<Instance>,
  view: Readonly<View>,
  settings: Settings,
  work: (signedIn: SignedInPage) => Promise<Result>,
): Promise<Result> {
  await instance.send("PATCH", "/api/settings/look", knownLook(settings));

  return rig.inContext(view, async (context) => {
    await context.route(/\/api\/items\/\d+\/(?:read|reading-progress)$/u, (route) => route.abort());
    await context.addCookies([cookieOf(instance)]);
    await context.addInitScript(
      ([key, value]) => {
        localStorage.setItem(key ?? "", value ?? "");
      },
      [STORAGE_KEY, JSON.stringify(settings)],
    );
    await context.addInitScript(withoutScrollbarRoom);
    const page = await context.newPage();

    const settled = async () => {
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(animationsDone);
    };

    return work({ page, settled });
  });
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

export async function keepHighlights(
  rig: Readonly<Rig>,
  instance: Readonly<Instance>,
  ids: Ids,
): Promise<void> {
  await onSignedInPage(
    rig,
    instance,
    { width: 1280, height: 800, scale: SCALE },
    DEFAULTS,
    async ({ page, settled }) => {
      await sequence(HIGHLIGHTS, async ({ key, exact }) => {
        await page.goto(`${instance.base}/items/${String(ids[key])}`);
        await page.getByText(exact.slice(0, 20)).first().waitFor();
        await settled();
        await page.evaluate((text) => {
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);

          for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
            const at = (node.textContent ?? "").indexOf(text);

            if (at >= 0) {
              const range = document.createRange();

              range.setStart(node, at);
              range.setEnd(node, at + text.length);
              getSelection()?.removeAllRanges();
              getSelection()?.addRange(range);
              document.dispatchEvent(new Event("selectionchange"));
              node.parentElement?.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));

              return;
            }
          }
        }, exact);
        await page
          .getByRole("button", { name: HIGHLIGHT_LABEL, exact: true })
          .evaluate((button) => {
            button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
          });
        await page.getByRole("button", { name: "Remove" }).first().waitFor({ state: "attached" });
      });
    },
  );
}
