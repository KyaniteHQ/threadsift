import { expect } from "@playwright/test";
import type { Page, Response, Route } from "@playwright/test";

import { ItemPageResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { RevisedItemSchema } from "../src/core/contract/revised-item.ts";

const REFUSED_READ_MS = 1000;

export async function refuseLater(route: Route): Promise<void> {
  if (route.request().method() !== "GET") {
    await route.fallback();

    return;
  }

  await new Promise<void>((wait) => {
    setTimeout(wait, REFUSED_READ_MS);
  });
  await route.abort("connectionrefused");
}

const LIST_READ_HOLD_MS = 1500;

export const listReads = (url: URL) => url.pathname === "/api/items";

export const aiSettings = (url: URL) => url.pathname === "/api/settings/ai";

export async function holdListRead(route: Route): Promise<void> {
  if (route.request().method() === "GET") {
    await new Promise<void>((wait) => {
      setTimeout(wait, LIST_READ_HOLD_MS);
    });
  }

  await route.fallback();
}

export function heldRequest(method: string) {
  const reached = Promise.withResolvers<void>();
  const { promise, resolve } = Promise.withResolvers<void>();

  return {
    reached: reached.promise,
    release: resolve,
    hold: async (route: Route): Promise<void> => {
      if (route.request().method() === method) {
        reached.resolve();
        await promise;
      }

      await route.fallback();
    },
  };
}

export const heldGet = () => heldRequest("GET");

export function heldAnswer(method: string) {
  const reached = Promise.withResolvers<void>();
  const answered = Promise.withResolvers<void>();
  const { promise, resolve } = Promise.withResolvers<void>();

  return {
    reached: reached.promise,
    release: async (): Promise<void> => {
      resolve();
      await answered.promise;
    },
    hold: async (route: Route): Promise<void> => {
      if (route.request().method() !== method) {
        await route.fallback();

        return;
      }

      const response = await route.fetch();
      const headers = Object.fromEntries(
        Object.entries(response.headers()).filter(([name]) => name !== "set-cookie"),
      );

      reached.resolve();
      await promise;
      await route.fulfill({ response, headers });
      answered.resolve();
    },
  };
}

export function savedThenListed(page: Page, saves: (answer: Response) => boolean) {
  let saved = false;
  const answer = page.waitForResponse((received) => {
    saved ||= saves(received);

    return saved;
  });
  const reload = page.waitForRequest(
    (request) => saved && request.method() === "GET" && listReads(new URL(request.url())),
  );

  return {
    answer,
    listed: async (id: number): Promise<void> => {
      const { itemRevision } = RevisedItemSchema.parse(await (await answer).json());
      const response = await (await reload).response();

      expect(response?.ok(), "the list read that follows the save").toBe(true);
      const listed = ItemPageResponseSchema.parse(await response?.json()).items.find(
        (item) => item.id === id,
      );

      expect(
        listed?.revision,
        "the revision the list read holds for the Item",
      ).toBeGreaterThanOrEqual(itemRevision);
    },
  };
}
