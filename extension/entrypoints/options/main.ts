import { browser } from "wxt/browser";

import { element } from "../../lib/page-look.ts";
import { TEXT } from "../../lib/text.ts";
import { loadSettingsForm, settingsForm } from "./settings-section.ts";

const root = document.querySelector("#root");

if (root === null) throw new Error("the settings page has no root element");

browser.storage.onChanged.addListener((_changes, area) => {
  if (area === "local") void loadSettingsForm();
});

root.append(element("h1", {}, TEXT.settingsTitle), settingsForm);

await loadSettingsForm();
