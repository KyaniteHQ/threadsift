import { expect } from "@playwright/test";
import type { BrowserContext, Page } from "@playwright/test";

import { DOCUMENT_HEADERS } from "../src/http/web-headers.ts";

const DOCUMENT_ADDRESSES: ReadonlySet<string> = new Set(["/", "/highlights"]);

const NO_INDEX = "noindex, nofollow";

const ANSWERS = [
  { address: "/", status: 200 },
  { address: "/highlights", status: 200 },
  { address: "/api/session", status: 200 },
  { address: "/api/v1/items", status: 401 },
  { address: "/robots.txt", status: 404 },
  { address: "/index.html", status: 307 },
  { address: "/share", status: 303 },
];

const PROBE_SCRIPT = "https://csp-probe.invalid/probe.js";

export async function watchContext(
  context: BrowserContext,
): Promise<(page: Page) => Promise<void>> {
  const violations: Array<string> = [];

  await context.addInitScript(
    (report: (violation: string) => void) => {
      document.addEventListener("securitypolicyviolation", (event) => {
        report(`${event.violatedDirective} ${event.blockedURI} ${event.sourceFile}`);
      });
    },
    (violation: string) => {
      violations.push(violation);
    },
    { exposeFunctions: true },
  );

  return async (page) => {
    await page.evaluate((src) => {
      const script = document.createElement("script");

      script.src = src;
      document.head.append(script);
    }, PROBE_SCRIPT);
    await expect
      .poll(() => violations.some((violation) => violation.includes(PROBE_SCRIPT)), {
        message: "the probe script's violation arrived",
      })
      .toBe(true);
    expect(violations.filter((violation) => !violation.includes(PROBE_SCRIPT))).toEqual([]);
  };
}

export async function expectAnswerHeaders(page: Page): Promise<void> {
  await Promise.all(
    ANSWERS.map(async ({ address, status }) => {
      const response = await page.request.get(address, { maxRedirects: 0 });

      expect.soft(response.status(), `status of ${address}`).toBe(status);
      expect.soft(response.headers()["x-robots-tag"], `X-Robots-Tag of ${address}`).toBe(NO_INDEX);

      if (DOCUMENT_ADDRESSES.has(address)) {
        for (const [name, value] of Object.entries(DOCUMENT_HEADERS)) {
          expect.soft(response.headers()[name.toLowerCase()], `${name} of ${address}`).toBe(value);
        }
      }
    }),
  );
}
