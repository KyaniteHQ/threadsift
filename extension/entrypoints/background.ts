import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";

import { exclusive, reconcileAccess } from "../lib/access.ts";
import { restrictStorage } from "../lib/credentials.ts";
import { warnOfCutOffSaves } from "../lib/save-port.ts";
import { servePort } from "../lib/worker-ports.ts";

export default defineBackground({
  main() {
    void restrictStorage();
    void warnOfCutOffSaves();
    browser.runtime.onStartup.addListener(() => {
      void exclusive(reconcileAccess);
    });
    browser.runtime.onInstalled.addListener(() => {
      void exclusive(reconcileAccess);
    });

    browser.runtime.onConnect.addListener(servePort);
  },
});
