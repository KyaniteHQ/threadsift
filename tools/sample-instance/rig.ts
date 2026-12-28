import { chromium } from "@playwright/test";
import type { BrowserContext } from "@playwright/test";

import { withCleanup } from "../../src/core/kernel/failure-log.ts";
import { RUN_AT } from "./clock.ts";

export const SCALE = 2;

const WAIT_MS = 30_000;

const RENDER_DEADLINE_MS = 60_000;

export interface View {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly phone?: boolean;
}

type CaptureContext = Readonly<
  Pick<BrowserContext, "addCookies" | "addInitScript" | "newPage" | "route">
>;

export interface Rig {
  readonly scratch: string;
  readonly inContext: <Result>(
    view: Readonly<View>,
    work: (context: CaptureContext) => Promise<Result>,
  ) => Promise<Result>;
}

export interface LaunchedRig {
  readonly rig: Rig;
  readonly close: () => Promise<void>;
}

export async function byDeadline<Result>(work: () => Promise<Result>): Promise<Result> {
  const expired = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    expired.reject(
      new Error(`The page did not finish within ${String(RENDER_DEADLINE_MS / 1000)} s.`),
    );
  }, RENDER_DEADLINE_MS);

  try {
    return await Promise.race([work(), expired.promise]);
  } finally {
    clearTimeout(timer);
  }
}

export async function launchRig(scratch: string): Promise<LaunchedRig> {
  const browser = await chromium.launch();

  return {
    rig: {
      scratch,
      inContext: async ({ width, height, scale, phone = false }, work) => {
        const context = await byDeadline(() =>
          browser.newContext({
            viewport: { width, height },
            deviceScaleFactor: scale,
            isMobile: phone,
            hasTouch: phone,
            timezoneId: "UTC",
            locale: "en-US",
          }),
        );

        context.setDefaultTimeout(WAIT_MS);
        context.setDefaultNavigationTimeout(WAIT_MS);

        return withCleanup(
          { event: "capture-context-not-closed", fields: {} },
          () =>
            byDeadline(async () => {
              await context.clock.setFixedTime(RUN_AT);

              return work(context);
            }),
          () => context.close(),
        );
      },
    },
    close: () => browser.close(),
  };
}
