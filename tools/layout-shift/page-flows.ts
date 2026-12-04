import { randomBytes } from "node:crypto";

import type { Locator, Page } from "@playwright/test";

import { LOGIN } from "../../web/src/access-text.ts";
import { EXPAND_READER } from "../../web/src/reader-text.ts";
import { type Press, type Steps, button, choose, inTurn, select, wait } from "./presses.ts";

export const readerActions =
  (grid: boolean): Steps =>
  (page, tools) => {
    const reader = page.locator(".reader").first();
    const note = page.getByRole("textbox", { name: "Note" });

    const expand: readonly Press[] =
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
      ["Mark read", () => button(reader, "Mark read").click()],
      ["Mark unread", () => button(reader, "Mark unread").click()],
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
      ["empty the Note again", () => note.fill("")],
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

function confirmationPresses(section: Locator, label: string): readonly Press[] {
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

function modelRetryPresses(page: Page): readonly Press[] {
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

export const settingsActions: Steps = (page, tools) => {
  const main = page.getByRole("main");
  const sections = page.getByRole("navigation", { name: "Settings sections" });
  const password = page.locator("#password");
  const provider = main.getByRole("combobox", { name: "Provider" });
  const jump: readonly Press[] = tools.phone
    ? [["Jump to section", () => button(page, "Jump to section").click()]]
    : [];

  return inTurn(page, tools, [
    ...jump,
    ["go to GitHub token", () => sections.getByRole("link", { name: "GitHub token" }).click()],
    ["Save token with no token", () => button(page.locator("#github"), "Save token").click()],
    ["Copy a command", () => button(main, "Copy").first().click()],
    ["Change password with empty fields", () => button(password, "Change password").click()],
    [
      "new passwords that differ",
      async () => {
        await password
          .getByLabel("Current password", { exact: true })
          .fill("a-made-up-current-passphrase");
        await password.getByLabel("New password", { exact: true }).fill("a-made-up-passphrase-1");
        await password
          .getByLabel("Confirm password", { exact: true })
          .fill("a-made-up-passphrase-2");
        await button(password, "Change password").click();
      },
    ],
    ...confirmationPresses(password, "Sign out of every browser"),
    ...confirmationPresses(page.locator("#tokens"), "Revoke all tokens"),
    ...modelRetryPresses(page),
    ["Provider Anthropic", select(provider, { label: "Anthropic" })],
    ["Provider OpenAI-compatible URL", select(provider, { label: "OpenAI-compatible URL" })],
    ...jump,
    ["go to Backup", () => sections.getByRole("link", { name: "Backup" }).click()],
  ]);
};

export const highlightsActions: Steps = (page, tools) => {
  const search = page.getByRole("searchbox", { name: "Search highlights and notes" });
  const bySource: readonly Press[] = tools.phone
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
    ["clear the search", () => search.fill("")],
    ...bySource,
    ["open a Highlight in the Reader", () => page.locator("main article a").first().click()],
  ]);
};

export const pageToPage: Steps = (page, tools) => {
  const go = (name: string): Press => [
    `go to ${name}`,
    async () => {
      if (tools.phone) {
        await button(page, "Menu").click();
        await page.getByRole("dialog").getByRole("link", { name, exact: true }).click();
      } else {
        await page.getByRole("banner").getByRole("link", { name, exact: true }).click();
      }
    },
  ];
  const main = page.getByRole("main");

  return inTurn(page, tools, [
    ...["Index", "Highlights", "Proposals", "Log", "Library", "Index"].map((name) => go(name)),
    ["open the Instance menu", () => button(page, tools.phone ? "Menu" : "Instance").click()],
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
    ["submit with no password", () => signIn.click()],
    [
      "submit a wrong password",
      async () => {
        await page.locator("input[type=password]").first().fill("a-wrong-made-up-passphrase");
        await signIn.click();
        await page.getByText(LOGIN.wrong).waitFor();
      },
    ],
    wait(page, 3000),
  ]);
};

function codePresses(page: Page, code: string): readonly Press[] {
  const codeBox = page.getByRole("textbox", { name: "Setup code" });
  const enter = (text: string) => async () => {
    await codeBox.fill(text);
    await button(page, "Continue").click();
  };

  return [
    ["Continue with no code", () => button(page, "Continue").click()],
    ["a wrong code", enter("wrong-code")],
    wait(page, 1500),
    ["the right code", enter(code)],
    wait(page, 1500),
  ];
}

function passwordPresses(page: Page): readonly Press[] {
  const password = randomBytes(16).toString("hex");
  const confirm = page.getByRole("textbox", { name: "Confirm password" });
  const create = (confirmed: string) => async () => {
    await page.getByRole("textbox", { name: "Password", exact: true }).fill(password);
    await confirm.fill(confirmed);
    await button(page, "Create password").click();
  };

  return [
    ["passwords that differ", create(password.slice(0, -1))],
    ["matching passwords", create(password)],
    wait(page, 5000),
  ];
}

export const setUp =
  (code: string): Steps =>
  (page, tools) =>
    inTurn(page, tools, [
      ...codePresses(page, code),
      ...passwordPresses(page),
      ["Start with an empty library", () => button(page, "Start with an empty library").click()],
      wait(page, 4000),
      ["Grid on the empty library", () => choose(page, "Layout", "Grid")],
      ["List on the empty library", () => choose(page, "Layout", "List")],
    ]);
