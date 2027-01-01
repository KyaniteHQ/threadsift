import { expect } from "@playwright/test";
import type { BrowserContext, Page } from "@playwright/test";

import { DIAGRAM_PATH } from "../src/core/contract/diagram-address.ts";
import { DIAGRAM_HEADERS, DOCUMENT_HEADERS } from "../src/http/web-headers.ts";

const PAGE_HEADERS: ReadonlyMap<string, Readonly<Record<string, string>>> = new Map<
  string,
  Readonly<Record<string, string>>
>([
  ["/", DOCUMENT_HEADERS],
  ["/highlights", DOCUMENT_HEADERS],
  [DIAGRAM_PATH, DIAGRAM_HEADERS],
]);

const NO_INDEX = "noindex, nofollow";

const ANSWERS = [
  { address: "/", status: 200 },
  { address: "/highlights", status: 200 },
  { address: "/api/session", status: 200 },
  { address: "/api/v1/items", status: 401 },
  { address: "/robots.txt", status: 404 },
  { address: "/index.html", status: 307 },
  { address: DIAGRAM_PATH, status: 200 },
  { address: `${DIAGRAM_PATH}.html`, status: 307 },
  { address: "/share", status: 303 },
];

const PROBE_PICTURE = "https://csp-probe.invalid/probe.png";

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
      new Image().src = src;
    }, PROBE_PICTURE);
    await expect
      .poll(() => violations.some((violation) => violation.includes(PROBE_PICTURE)), {
        message: "the probe picture's violation arrived",
      })
      .toBe(true);
    expect(violations.filter((violation) => !violation.includes(PROBE_PICTURE))).toEqual([]);
  };
}

export async function expectAnswerHeaders(page: Page): Promise<void> {
  await Promise.all(
    ANSWERS.map(async ({ address, status }) => {
      const response = await page.request.get(address, { maxRedirects: 0 });

      expect.soft(response.status(), `status of ${address}`).toBe(status);
      expect.soft(response.headers()["x-robots-tag"], `X-Robots-Tag of ${address}`).toBe(NO_INDEX);

      for (const [name, value] of Object.entries(PAGE_HEADERS.get(address) ?? {})) {
        expect.soft(response.headers()[name.toLowerCase()], `${name} of ${address}`).toBe(value);
      }
    }),
  );
}
