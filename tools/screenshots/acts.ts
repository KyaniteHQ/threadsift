import type { Page } from "@playwright/test";

export type Act = (page: Page) => Promise<void>;

export interface Screen {
  readonly name: string;
  readonly path: string;
  readonly from?: "empty" | "signed-out";
  readonly before?: Act;
  readonly held?: boolean;
  readonly open?: Act;
}

export const press =
  (name: string | RegExp): Act =>
  async (page) => {
    await page.getByRole("button", { name }).first().click();
  };

export const refuse =
  (url: string, status: number | null): Act =>
  async (page) => {
    await page.route(url, async (route) => {
      if (status !== null) await route.fulfill({ status, json: {} });
    });
  };

export const answer =
  (url: string, json: object, status = 200): Act =>
  async (page) => {
    await page.route(url, (route) => route.fulfill({ status, json }));
  };

export const steps =
  (...acts: ReadonlyArray<Act>): Act =>
  async (page) => {
    for (const act of acts) await act(page);
  };
