import type { Page } from "@playwright/test";

import type { Settings } from "../../design/system/settings-table.ts";
import { STORAGE_KEY } from "../../design/system/settings.ts";
import { knownLook } from "../../src/core/contract/look-contract.ts";
import type { Instance } from "./instance.ts";
import type { Rig, View } from "./rig.ts";

interface Cookie {
  readonly name: string;
  readonly value: string;
}

export function cookieOf({ cookie }: Pick<Instance, "cookie">): Cookie {
  const at = cookie.indexOf("=");

  return { name: cookie.slice(0, at), value: cookie.slice(at + 1) };
}

export const browserCookie = ({ name, value }: Cookie) => ({
  name,
  value,
  domain: "127.0.0.1",
  path: "/",
  expires: -1,
  httpOnly: true,
  secure: true,
  sameSite: "Lax" as const,
});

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

export async function withoutOpening(browser: Readonly<Pick<Page, "route">>): Promise<void> {
  await browser.route(/\/api\/items\/\d+\/opened$/u, (route) => route.abort());
}

interface SignedInPage {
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
    await withoutOpening(context);
    await context.addCookies([browserCookie(cookieOf(instance))]);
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
