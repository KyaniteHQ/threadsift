import type { Page } from "@playwright/test";
import { z } from "zod";

import { libraryHeader } from "../../smoke/library-header.ts";
import { sequence } from "../readme-images/sequence.ts";
import { measureLookApply } from "./look-apply.ts";
import { button, choose, fill, inTurn, select, wait } from "./presses.ts";
import type { Press, Steps } from "./presses.ts";

const ItemsSchema = z.object({ items: z.array(z.looseObject({ id: z.number() })) });

const ROWS = "article.it a.it-open";

async function added(
  page: Page,
  marks: ReadonlyArray<string>,
): Promise<ReadonlyArray<{ id: number }>> {
  const answer: unknown = await page.evaluate(async () => {
    const response = await fetch("/api/items");
    const body: unknown = await response.json();

    return body;
  });

  return ItemsSchema.parse(answer).items.filter((item) =>
    marks.some((mark) => JSON.stringify(item).includes(mark)),
  );
}

async function removeItems(page: Page, marks: ReadonlyArray<string>): Promise<void> {
  const headers = await libraryHeader(page.request, new URL("/api/session", page.url()).href);

  await sequence(await added(page, marks), async ({ id }) => {
    await page.evaluate(
      async ([path, library]) => {
        await fetch(path, { method: "DELETE", headers: library });
      },
      [`/api/items/${String(id)}`, headers] as const,
    );
  });

  const left = await added(page, marks);

  if (left.length > 0) throw new Error(`${String(left.length)} added Items are still there`);
}

export const openAndClose =
  (variant: string): Steps =>
  async (page, tools) => {
    const rows = page.locator(ROWS);
    const sheet = variant === "grid" && !tools.phone;
    const next: ReadonlyArray<Press> = sheet
      ? [["next Item", () => page.getByRole("button", { name: "Next item", exact: true }).click()]]
      : [];
    const second: ReadonlyArray<Press> =
      variant === "list" && !tools.phone
        ? [["open the 6th Item", () => rows.nth(5).click()]]
        : [
            [
              "close the Item with the first control of the bar",
              () => page.locator(".rd-bar button").first().click(),
            ],
            ["open the 1st Item again", () => rows.nth(0).click()],
            [
              "close with the first control of the bar",
              () => page.locator(".rd-bar button").first().click(),
            ],
          ];

    await inTurn(page, tools, [
      ["open the 3rd Item", () => rows.nth(2).click()],
      ...next,
      ...second,
    ]);
  };

export const filterAndSearch: Steps = async (page, tools) => {
  const filters: ReadonlyArray<Press> = tools.phone
    ? [["Filters", () => button(page, "Filters").click()]]
    : [];
  const chip = (group: string, name: RegExp) => () =>
    page.getByRole("group", { name: group }).getByRole("button", { name }).click();
  const topic = page.getByRole("combobox", { name: "Topic" });
  const tag = page.getByRole("combobox", { name: "Tag" });
  const search = page.getByRole("searchbox", { name: "Search items" });

  await inTurn(page, tools, filters);

  const asChips = (await page.getByRole("group", { name: "Topic" }).count()) > 0;
  const narrow: ReadonlyArray<Press> = asChips
    ? [
        ["Topic Home servers", chip("Topic", /^Home servers/u)],
        [
          "open the Tag group",
          async () => {
            await page.locator("summary").filter({ hasText: /^Tag$/u }).click();
            await page.getByRole("group", { name: "Tag", exact: true }).waitFor();
          },
        ],
      ]
    : [
        ["Topic, 2nd option", select(topic, { index: 2 })],
        ["Tag, 2nd option", select(tag, { index: 2 })],
      ];
  const widen: ReadonlyArray<Press> = asChips
    ? [["Topic off", chip("Topic", /^Home servers/u)]]
    : [
        ["Topic off", select(topic, { index: 0 })],
        ["Tag off", select(tag, { index: 0 })],
      ];

  await inTurn(page, tools, [
    ["Source Article", chip("Source", /^Article/u)],
    ...narrow,
    ["all Sources", chip("Source", /^All/u)],
    ...widen,
    ...filters,
    ["type a search", () => search.pressSequentially("backup", { delay: 120 })],
    ["search for text no Item holds", () => search.pressSequentially("zzqq", { delay: 120 })],
    ["clear the search", () => fill(search, "")],
  ]);
};

export const paste =
  (variant: string): Steps =>
  async (page, tools) => {
    const stamp = String(Date.now());
    const link = `https://x.com/shiftsweep_madeup_handle/status/9${stamp.slice(-12)}`;
    const unreachable = `https://shiftsweep-madeup-${stamp.slice(-8)}.invalid/page`;
    const add = (text: string) => async () => {
      await fill(page.getByRole("textbox", { name: "Link to add" }), text);
      await button(page, "Add").click();
    };
    const closeKnown: ReadonlyArray<Press> =
      variant === "list" && !tools.phone
        ? []
        : [
            [
              "close the Item the known link opened",
              () => page.locator(".rd-bar button").first().press("Enter"),
            ],
          ];
    const overSheet: ReadonlyArray<Press> =
      variant === "grid" && !tools.phone
        ? [
            ["open an Item while the Paste card shows", () => page.locator(ROWS).nth(3).click()],
            ["close the Sheet", () => page.locator(".rd-bar button").first().press("Enter")],
          ]
        : [];

    await inTurn(page, tools, [
      ["paste a new X link", add(link)],
      wait(page, 8000),
      ["paste the same link again", add(link)],
      wait(page, 8000),
      ...closeKnown,
      ["paste text that is no link", add("not a link")],
      wait(page, 7000),
      ["paste a link that cannot be fetched", add(unreachable)],
      ...overSheet,
      wait(page, 8000),
      [
        "remove the pasted Items",
        () => removeItems(page, [stamp.slice(-12), unreachable.slice(8, 40)]),
      ],
    ]);
  };

export const changeLayout: Steps = (page, tools) =>
  inTurn(page, tools, [
    ["Layout Grid", () => choose(page, "Layout", "Grid")],
    ["Layout List", () => choose(page, "Layout", "List")],
  ]);

export const changeLook =
  (opener: ".mh-row" | ".rd-bar"): Steps =>
  (page, tools) => {
    const panel = page.getByRole("dialog", { name: "Look settings" });
    const pick = (group: string, name: string): Press => [
      `${group} ${name}`,
      () => choose(panel, group, name),
    ];

    return inTurn(page, tools, [
      ["open Look settings", () => button(page.locator(opener), "Look settings").click()],
      pick("Text size", "Large"),
      pick("Text width", "Wide"),
      pick("Hyphenation", "On"),
      pick("Justification", "On"),
      pick("Density", "Comfortable"),
      pick("Card images", "Off"),
      pick("Theme", "Dark"),
      pick("Accent", "Cobalt"),
      [
        "Font Workbench",
        () =>
          measureLookApply(
            page,
            tools,
            "font",
            "workbench",
            select(panel.getByRole("combobox", { name: "Font" }), {
              label: "Commit Mono + Schibsted Grotesk",
            }),
          ),
      ],
      wait(page, 3000),
      [
        "Style Broadsheet",
        () =>
          measureLookApply(page, tools, "style", "broadsheet", () =>
            choose(panel, "Style", "Broadsheet"),
          ),
      ],
      wait(page, 3000),
      ["Reset look", () => button(panel, "Reset look").click()],
      pick("Theme", "Light"),
      ["close Look settings", () => page.keyboard.press("Escape")],
    ]);
  };

export const importRun: Steps = async (page, tools) => {
  const stamp = String(Date.now()).slice(-10);
  const links = ["1", "2", "3"].map(
    (digit) => `https://x.com/shiftsweep_madeup_handle/status/8${digit}${stamp}`,
  );

  await inTurn(page, tools, [
    [
      "type three links",
      () => fill(page.getByRole("textbox", { name: "Links" }), links.join("\n")),
    ],
    ["Start import", () => button(page, "Start import").click()],
    wait(page, 11_000),
    [
      "remove the imported Items",
      () =>
        removeItems(
          page,
          links.map((link) => link.slice(-11)),
        ),
    ],
  ]);
};
