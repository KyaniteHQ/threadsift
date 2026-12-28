import type { Page } from "@playwright/test";

import { AiSettingsViewSchema } from "../../src/core/contract/ai-settings-contract.ts";
import type { AiSettingsView, ModelList } from "../../src/core/contract/ai-settings-contract.ts";
import { withCleanup } from "../../src/core/kernel/failure-log.ts";
import { answerJson } from "../answer-json.ts";
import { button } from "./presses.ts";
import type { Press, Steps } from "./presses.ts";

type Saved = NonNullable<AiSettingsView["settings"]>;

const EFFORTS = ["low", "medium", "high"];
const LEVEL_MODEL = { id: "fixture-model", efforts: EFFORTS };
const API: Saved = {
  family: "http",
  provider: "anthropic",
  baseUrl: "",
  model: LEVEL_MODEL.id,
  effort: "medium",
};
const CUSTOM: Saved = {
  family: "cli",
  provider: "codex",
  choice: "custom",
  model: LEVEL_MODEL.id,
  effort: "high",
};

const CASES = {
  levels: { settings: API, list: { kind: "listed", source: "provider", models: [LEVEL_MODEL] } },
  custom: { settings: CUSTOM, list: { kind: "listed", source: "cli", models: [LEVEL_MODEL] } },
  catalog: {
    settings: CUSTOM,
    list: {
      kind: "listed",
      source: "cli",
      models: [
        LEVEL_MODEL,
        ...Array.from({ length: 24 }, (_, i) => ({
          id: `fixture-${String(i)}`,
          label: `Catalog model ${String(i)}`,
        })),
      ],
    },
  },
  failure: { settings: API, list: { kind: "unlisted", reason: "unreachable" } },
} as const satisfies Record<string, { settings: Saved; list: ModelList }>;

function offsets(page: Page) {
  return page.locator("#ai").evaluate((section) => {
    const top = section.getBoundingClientRect().top;
    const relative = (selector: string) => {
      const node = section.querySelector(selector);
      return node ? node.getBoundingClientRect().top - top : null;
    };
    return {
      actions: relative('button[type="submit"]'),
      model: relative('input[name="model"]'),
      effort: relative('[data-slot="effort"]'),
    };
  });
}

function metricsOf(page: Page) {
  return page.locator('#ai div:has(> [data-slot="model"])').evaluate((field) => ({
    filter: field.querySelector('input[type="search"]') !== null,
    choices: field.querySelectorAll('input[name="modelChoice"]').length,
    effortChoices: field.querySelectorAll('input[name="effort"][type="radio"]').length,
    unused: [...field.querySelectorAll("[data-slot]")].map(
      (slot) =>
        slot.getBoundingClientRect().height -
        (slot.lastElementChild?.getBoundingClientRect().height ?? 0),
    ),
    overflow: getComputedStyle(field).overflowY,
  }));
}

function checkControls(
  metrics: Awaited<ReturnType<typeof metricsOf>>,
  visit: string,
  name: keyof typeof CASES,
) {
  const { list } = CASES[name];
  if (
    metrics.overflow === "auto" ||
    (visit === "remembered" && metrics.unused.some((size) => size > 0))
  ) {
    throw new Error("Model region retained excess space or an outer scroller");
  }
  if (
    list.kind === "listed" &&
    (metrics.effortChoices === 0 ||
      metrics.filter !== (name === "catalog") ||
      metrics.choices < list.models.length)
  ) {
    throw new Error("Model or effort choices are missing");
  }
}

async function sample(
  page: Page,
  settle: () => Promise<void>,
  name: keyof typeof CASES,
  visit: "first" | "remembered",
) {
  const { list } = CASES[name];
  const release = Promise.withResolvers<void>();
  const path = "**/api/settings/ai/models";
  await page.route(path, async (route) => {
    await release.promise;
    await route.fulfill({ json: list });
  });
  const measured = async () => {
    await Promise.all([page.waitForRequest(path), page.reload()]);
    await page.locator('#ai [data-slot="model"] input[name="model"]').waitFor();
    const before = await offsets(page);
    release.resolve();
    const target =
      list.kind === "listed"
        ? page.locator('#ai input[name="modelChoice"]').first()
        : page.locator('#ai [data-slot="model"]').getByRole("button", { name: "Try again" });
    await target.waitFor({ state: "attached" });
    await settle();
    const after = await offsets(page);
    const metrics = await metricsOf(page);
    process.stdout.write(
      `${JSON.stringify({ name, visit, width: page.viewportSize()?.width, before, after, metrics })}\n`,
    );
    if (
      before.actions !== after.actions ||
      (list.kind === "unlisted" && before.model !== after.model)
    ) {
      throw new Error("Model answer moved a control");
    }
    checkControls(metrics, visit, name);
  };
  await withCleanup({ event: "model-route-not-removed", fields: {} }, measured, async () => {
    release.resolve();
    await page.unroute(path);
  });
}

export function modelRetryPresses(page: Page): ReadonlyArray<Press> {
  const ai = page.locator("#ai");
  return [
    [
      "AI Save with the saved values",
      async () => {
        await page.route(
          "**/api/settings/ai/models",
          (route) => route.fulfill({ status: 503, json: { error: "unavailable" } }),
          { times: 1 },
        );
        await button(ai, "Save").click();
      },
    ],
    [
      "Model list Try again",
      async () => {
        await button(ai, "Try again").click();
        await ai.getByRole("radiogroup", { name: "Model", exact: true }).waitFor();
      },
    ],
  ];
}

export function modelRegionCase(name: keyof typeof CASES): Steps {
  return async (page, { settle }) => {
    const { settings } = CASES[name];
    await page.route("**/api/settings/ai", async (route) => {
      const response = await route.fetch();
      const original = await answerJson("GET /api/settings/ai", response, AiSettingsViewSchema);
      await route.fulfill({
        response,
        json: {
          ...original,
          settings,
          signedIn: ["codex"],
          providers: [settings.provider],
          recommendations: {},
        },
      });
    });
    await sample(page, settle, name, "first");
    await sample(page, settle, name, "remembered");
  };
}
