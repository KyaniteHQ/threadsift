import type { Locator, Page } from "@playwright/test";

import { sequence } from "../readme-images/sequence.ts";

const AFTER_PRESS_MS = 1000;

const PRESS_TIMEOUT_MS = 8000;

export interface Tools {
  readonly phone: boolean;
  readonly settle: () => Promise<void>;
}

export type Steps = (page: Page, tools: Tools) => Promise<void>;

export type Press = readonly [label: string, act: () => Promise<void>];

export interface SessionState {
  readonly cookies: readonly {
    readonly name: string;
    readonly value: string;
    readonly domain: string;
    readonly path: string;
    readonly expires: number;
    readonly httpOnly: boolean;
    readonly secure: boolean;
    readonly sameSite: "Lax";
  }[];
  readonly origins: readonly {
    readonly origin: string;
    readonly localStorage: readonly { readonly name: string; readonly value: string }[];
  }[];
}

export interface Screen {
  readonly name: string;
  readonly path: string;
  readonly storageState: SessionState;
  readonly ready: (page: Page) => Promise<void>;
  readonly steps: Steps | undefined;
}

export async function inTurn(page: Page, tools: Tools, presses: readonly Press[]): Promise<void> {
  const failed: string[] = [];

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
  (list: Locator, option: { label: string } | { index: number }) => async () => {
    await list.selectOption(option);
  };

export const wait = (page: Page, ms: number): Press => [
  `wait ${String(ms)} ms`,
  () => page.waitForTimeout(ms),
];

export async function loaded(page: Page): Promise<void> {
  await page.locator("main:visible, form:visible, .reader:visible").first().waitFor();
  await page.waitForFunction(
    () => document.querySelector('main[aria-busy="true"], .pg-ghost, .it-ghost') === null,
  );
}
