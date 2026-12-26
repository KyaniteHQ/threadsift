import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { sequence } from "../sample-instance/sequence.ts";

const AFTER_PRESS_MS = 1000;

const PRESS_TIMEOUT_MS = 8000;

export interface Tools {
  readonly phone: boolean;
  readonly settle: () => Promise<void>;
}

export type Steps = (page: Page, tools: Tools) => Promise<void>;

export type Press = readonly [label: string, act: () => Promise<void>];

export interface SessionState {
  readonly cookies: ReadonlyArray<{
    readonly name: string;
    readonly value: string;
    readonly domain: string;
    readonly path: string;
    readonly expires: number;
    readonly httpOnly: boolean;
    readonly secure: boolean;
    readonly sameSite: "Lax";
  }>;
  readonly origins: ReadonlyArray<{
    readonly origin: string;
    readonly localStorage: ReadonlyArray<{ readonly name: string; readonly value: string }>;
  }>;
}

export interface Screen {
  readonly name: string;
  readonly path: string;
  readonly storageState: SessionState;
  readonly ready: (page: Page) => Promise<void>;
  readonly steps: Steps | undefined;
}

export async function inTurn(
  page: Page,
  tools: Tools,
  presses: ReadonlyArray<Press>,
): Promise<void> {
  const failed: Array<string> = [];

  page.setDefaultTimeout(PRESS_TIMEOUT_MS);
  await sequence(presses, async ([label, act]) => {
    try {
      await act();
    } catch (error) {
      failed.push(`${label}: ${String(error).split("\n")[0] ?? ""}`);
    }
    await tools.settle();
    await page.waitForTimeout(AFTER_PRESS_MS);
  });
  if (failed.length > 0) throw new Error(`presses failed: ${failed.join(" | ")}`);
}

export const button = (scope: Page | Locator, name: string): Locator =>
  scope.getByRole("button", { name, exact: true });

export const choose = (scope: Page | Locator, group: string, name: string): Promise<void> =>
  scope
    .getByRole("radiogroup", { name: group })
    .getByRole("radio", { name, exact: true })
    .check({ force: true });

export const select =
  (list: Locator, option: { readonly label: string } | { readonly index: number }) => async () => {
    await list.click();
    const target = await list.evaluate((node, wanted) => {
      if (!(node instanceof HTMLSelectElement) || !node.matches(":open")) {
        throw new Error("The select did not open");
      }
      const choices = [...node.options].filter((choice) => !choice.matches(":disabled"));
      const downs = choices.findIndex((choice) =>
        "label" in wanted ? choice.label === wanted.label : choice.index === wanted.index,
      );
      const found = choices[downs];
      if (found === undefined) throw new Error("The select has no such option");
      return { downs, value: found.value };
    }, option);
    const keys = ["Home", ...Array.from({ length: target.downs }, () => "ArrowDown"), "Enter"];
    await sequence(keys, (key) => list.page().keyboard.press(key));
    await expect(list).toHaveValue(target.value);
  };

export async function fill(box: Locator, text: string): Promise<void> {
  await box.fill("");
  await box.pressSequentially(text);
}

export const wait = (page: Page, ms: number): Press => [
  `wait ${String(ms)} ms`,
  () => page.waitForTimeout(ms),
];

export async function loaded(page: Page): Promise<void> {
  await page
    .locator("main:visible, form:visible, .reader:visible, .st-list:visible")
    .first()
    .waitFor();
  await page.waitForFunction(
    () => document.querySelector('main[aria-busy="true"], .pg-ghost, .it-ghost') === null,
  );
}
