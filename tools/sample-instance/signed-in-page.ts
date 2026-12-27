import type { Page } from "@playwright/test";

import type { Settings } from "../../design/system/settings-table.ts";
import { STORAGE_KEY } from "../../design/system/settings.ts";
import { knownLook } from "../../src/core/contract/look-contract.ts";
import type { Instance } from "./instance.ts";
import type { Rig, View } from "./rig.ts";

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

export function dropFocus(): void {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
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
