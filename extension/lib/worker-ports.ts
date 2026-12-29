import { browser } from "wxt/browser";
import type { Browser } from "wxt/browser";

import { changeSettings } from "./change.ts";
import { loadConfigView } from "./credentials.ts";
import { logFailure } from "./log.ts";
import { CONFIG_PORT, SAVE_PORT, SETTINGS_PORT } from "./ports.ts";
import { serveSave } from "./save-port.ts";
import { SettingsRequestSchema } from "./state.ts";
import type { ChangeAnswer, ConfigView } from "./state.ts";

type Port = Browser.runtime.Port;

async function serve(port: Port, compute: () => Promise<ConfigView | ChangeAnswer>): Promise<void> {
  try {
    port.postMessage(await compute());
  } catch (cause) {
    logFailure(`${port.name}-answer-failed`, cause);
    port.disconnect();
  }
}

function fromOwnPage(url: string | undefined): boolean {
  return URL.parse(url ?? "")?.origin === new URL(browser.runtime.getURL("/")).origin;
}

export function servePort(port: Port): void {
  const { sender } = port;

  if (sender?.id !== browser.runtime.id) return;

  if (!fromOwnPage(sender.url)) {
    port.disconnect();

    return;
  }

  switch (port.name) {
    case SAVE_PORT:
      void serveSave(port);
      break;
    case CONFIG_PORT:
      void serve(port, loadConfigView);
      break;
    case SETTINGS_PORT:
      port.onMessage.addListener((message) => {
        void serve(port, () => changeSettings(SettingsRequestSchema.parse(message)));
      });
      break;
    default:
      break;
  }
}
