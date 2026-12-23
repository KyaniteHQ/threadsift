import type { Locator, Page } from "@playwright/test";

import { mainPages, menuEntry, openOwnerMenu } from "../../smoke/screen-checks.ts";
import { LOGIN, OWNER_KEY, SETTINGS, SETUP } from "../../web/src/access-text.ts";
import { BOT_SETUP_TEXT } from "../../web/src/bot-setup-text.ts";
import { GROK_BOT_TEXT } from "../../web/src/grok-bot-text.ts";
import { MENU_PAGES } from "../../web/src/pages.ts";
import { EXPAND_READER } from "../../web/src/reader-text.ts";
import { modelRetryPresses } from "./model-flows.ts";
import { button, choose, fill, inTurn, select, wait } from "./presses.ts";
import type { Press, Steps } from "./presses.ts";

export const readerActions =
  (grid: boolean): Steps =>
  (page, tools) => {
    const reader = page.locator(".reader").first();
    const note = page.getByRole("textbox", { name: "Note" });

    const expand: ReadonlyArray<Press> =
      grid && !tools.phone ? [[EXPAND_READER, () => button(reader, EXPAND_READER).click()]] : [];

    return inTurn(page, tools, [
      ...expand,
      [
        "jump to Comments",
        () =>
          page
            .getByRole("button", { name: /^Comments/u })
            .first()
            .click(),
      ],
      [
        "type a Note",
        async () => {
          await note.click();
          await page.keyboard.type("A first line of the note.\nA second line.\nA third line.", {
            delay: 40,
          });
        },
      ],
      wait(page, 1500),
      ["empty the Note again", () => fill(note, "")],
      wait(page, 1500),
      [
        "open the Topic page from the Reader",
        () =>
          page
            .getByRole("link", { name: /topic page$/u })
            .first()
            .click(),
      ],
    ]);
  };

export const focusInReaderBar: Steps = (page, tools) => {
  const slot = page.locator(".reader-slot").first();
  const bar = page.locator(".rd-bar");

  return inTurn(page, tools, [
    [
      "scroll the Reader by wheel",
      async () => {
        await slot.hover();
        await page.mouse.wheel(0, 900);
      },
    ],
    [
      "open Look settings from the bar, close with Escape",
      async () => {
        await button(bar, "Look settings").click();
        await page.keyboard.press("Escape");
      },
    ],
    ["focus the first control of the bar", () => bar.locator("button").first().focus()],
  ]);
};

function confirmationPresses(section: Locator, label: string): ReadonlyArray<Press> {
  const confirm = section
    .locator("fieldset")
    .filter({ has: section.page().getByRole("button", { name: label, exact: true }) });
  return [
    [
      `open ${label}`,
      async () => {
        await button(section, label).click();
        await button(confirm, "Cancel").waitFor();
      },
    ],
    [
      `cancel ${label}`,
      async () => {
        await button(confirm, "Cancel").click();
        await confirm.waitFor({ state: "detached" });
        await button(section, label).waitFor();
      },
    ],
  ];
}

export const settingsActions: Steps = (page, tools) => {
  const main = page.getByRole("main");
  const sections = page.getByRole("navigation", { name: "Settings sections" });
  const keySection = page.locator("#owner-key");
  const tokens = page.locator("#tokens");
  const provider = main.getByRole("combobox", { name: "Provider" });
  const jump: ReadonlyArray<Press> = tools.phone
    ? [["Jump to section", () => button(page, "Jump to section").click()]]
    : [];

  return inTurn(page, tools, [
    ...jump,
    ["go to GitHub token", () => sections.getByRole("link", { name: "GitHub token" }).click()],
    ["Save token with no token", () => button(page.locator("#github"), "Save token").click()],
    [
      "Create token with no scope",
      async () => {
        await fill(tokens.getByLabel(SETTINGS.tokenName, { exact: true }), "Sweep token");
        await tokens.getByRole("checkbox", { name: SETTINGS.scopeRead, exact: true }).uncheck();
        await tokens.getByRole("checkbox", { name: SETTINGS.scopeAdd, exact: true }).uncheck();
        await button(tokens, SETTINGS.createToken).click();
        await tokens.getByText(SETTINGS.scopesRequired).waitFor();
      },
    ],
    ["Change owner key with no current key", () => button(keySection, OWNER_KEY.change).click()],
    [
      "change with a wrong owner key",
      async () => {
        await fill(keySection.getByLabel(OWNER_KEY.current, { exact: true }), "wrong-owner-key");
        await button(keySection, OWNER_KEY.change).click();
        await keySection.getByText(OWNER_KEY.currentWrong).waitFor();
      },
    ],
    ...confirmationPresses(keySection, "Sign out of every browser"),
    ...confirmationPresses(page.locator("#tokens"), "Revoke all tokens"),
    ...modelRetryPresses(page),
    ["Provider Anthropic", select(provider, { label: "Anthropic" })],
    ["Provider OpenAI-compatible URL", select(provider, { label: "OpenAI-compatible URL" })],
    ...jump,
    ["go to Backup", () => sections.getByRole("link", { name: "Backup" }).click()],
  ]);
};

export const botSetupActions: Steps = async (page, tools) => {
  const templateStep = page
    .getByRole("main")
    .getByRole("listitem")
    .filter({ hasText: BOT_SETUP_TEXT.templateLabel });

  const webhookStep = page
    .getByRole("main")
    .getByRole("listitem")
    .filter({ hasText: BOT_SETUP_TEXT.step3Title });

  const address = webhookStep.getByLabel(GROK_BOT_TEXT.addressLabel, { exact: true });
  const save = (when: string, value: string, refusal: string): Press => [
    `Save the webhook ${when}`,
    async () => {
      await fill(address, value);
      await button(webhookStep, GROK_BOT_TEXT.save).click();
      await webhookStep.getByText(refusal).waitFor();
    },
  ];

  await page.context().grantPermissions(["clipboard-write"]);
  await inTurn(page, tools, [
    [
      "Copy the template address",
      async () => {
        await button(templateStep, SETTINGS.copy).click();
        await button(templateStep, SETTINGS.copied).waitFor();
      },
    ],
    save("with an address and no key", "https://example.com/hook", GROK_BOT_TEXT.keyNeeded),
    save("with no address", "", GROK_BOT_TEXT.invalidAddress),
  ]);
};

export const todayActions: Steps = (page, tools) => {
  const title = page.getByRole("main").locator("a.rl-open").first();

  return inTurn(page, tools, [
    [
      "open an Item from the Today page",
      async () => {
        await title.click();
        await page.locator(".reader").first().waitFor();
      },
    ],
    [
      "go back to the Today page",
      async () => {
        await page.goBack();
        await page.waitForURL("/today");
        await title.waitFor();
      },
    ],
  ]);
};

export const highlightsActions: Steps = (page, tools) => {
  const search = page.getByRole("searchbox", { name: "Search highlights and notes" });
  const bySource: ReadonlyArray<Press> = tools.phone
    ? []
    : [
        [
          "Source Article",
          () =>
            page
              .getByRole("group", { name: "Source" })
              .getByRole("button", { name: /^Article/u })
              .click(),
        ],
      ];

  return inTurn(page, tools, [
    ["type a search", () => search.pressSequentially("rattle", { delay: 120 })],
    ["clear the search", () => fill(search, "")],
    ...bySource,
    ["open a Highlight in the Reader", () => page.locator("main article a").first().click()],
  ]);
};

export const pageToPage: Steps = (page, tools) => {
  const go = (name: string): Press => [
    `go to ${name}`,
    async () => {
      if (MENU_PAGES.some(({ label }) => label === name)) {
        await openOwnerMenu(page);
        await menuEntry(page, name).click();
      } else {
        await mainPages(page).getByRole("link", { name, exact: true }).click();
      }
    },
  ];
  const main = page.getByRole("main");

  return inTurn(page, tools, [
    ...["Index", "Highlights", "Proposals", "Log", "Library", "Index"].map((name) => go(name)),
    ["open the Menu", () => openOwnerMenu(page)],
    ["close it with Escape", () => page.keyboard.press("Escape")],
    [
      "open a Topic page from the Index",
      () =>
        main
          .getByRole("link", { name: /topic page$/u })
          .nth(1)
          .click(),
    ],
    ["open an Item from the Topic page", () => main.locator("article a").first().click()],
  ]);
};

export const signInRefusals: Steps = (page, tools) => {
  const signIn = page.getByRole("button", { name: /sign in/iu });

  return inTurn(page, tools, [
    ["submit with no owner key", () => signIn.click()],
    [
      "submit a wrong owner key",
      async () => {
        await fill(page.getByLabel(OWNER_KEY.title, { exact: true }), "wrong-owner-key");
        await signIn.click();
        await page.getByText(LOGIN.wrong).waitFor();
      },
    ],
    wait(page, 3000),
  ]);
};

function codePresses(page: Page, code: string): ReadonlyArray<Press> {
  const codeBox = page.getByRole("textbox", { name: "Setup code" });
  const enter = (text: string) => async () => {
    await fill(codeBox, text);
    await button(page, SETUP.create).click();
  };

  return [
    ["Create owner key with no code", () => button(page, SETUP.create).click()],
    ["a wrong code", enter("wrong-code")],
    wait(page, 1500),
    ["the right code", enter(code)],
    wait(page, 1500),
  ];
}

export const setUp =
  (code: string): Steps =>
  (page, tools) =>
    inTurn(page, tools, [
      ...codePresses(page, code),
      ["Continue from the owner key", () => button(page, SETUP.continue).click()],
      ["Start with an empty library", () => button(page, "Start with an empty library").click()],
      wait(page, 4000),
      ["Grid on the empty library", () => choose(page, "Layout", "Grid")],
      ["List on the empty library", () => choose(page, "Layout", "List")],
    ]);
