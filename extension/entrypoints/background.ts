import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";

import { exclusive, reconcileAccess } from "../lib/access.ts";
import { restrictStorage } from "../lib/credentials.ts";
import { servePort } from "../lib/worker-ports.ts";

export default defineBackground({
  main() {
    void restrictStorage();
    browser.runtime.onStartup.addListener(() => {
      void exclusive(reconcileAccess);
    });
    browser.runtime.onInstalled.addListener(() => {
      void exclusive(reconcileAccess);
    });

    browser.runtime.onConnect.addListener(servePort);
  },
});
