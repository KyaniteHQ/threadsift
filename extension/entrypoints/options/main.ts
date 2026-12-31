import { browser } from "wxt/browser";

import { brand } from "../../lib/page-look.ts";
import { TEXT } from "../../lib/text.ts";
import { loadSettingsForm, settingsForm } from "./settings-section.ts";

const PAGE_CLASS = "mx-auto grid max-w-door gap-6 px-5 py-6 md:py-16";

const root = document.querySelector("#root");

if (root === null) throw new Error("the settings page has no root element");

browser.storage.onChanged.addListener((_changes, area) => {
  if (area === "local") void loadSettingsForm();
});

root.className = PAGE_CLASS;
root.append(brand(TEXT.settingsTitle), settingsForm);

await loadSettingsForm();
