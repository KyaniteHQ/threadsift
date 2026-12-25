import { useCallback } from "react";

import type { XReaderChoice } from "../../../src/core/contract/x-settings-contract.ts";
import { X_API_TEXT as copy } from "../base/x-api-text.ts";
import { X_TEXT } from "../base/x-text.ts";
import { useActionFlow, runningAction } from "../kit/use-settings-action.ts";
import type { RunAction } from "../kit/use-settings-action.ts";
import type { useXSettings } from "./use-x-settings.ts";
import { saveXReader } from "./x-api.ts";
import type { XSectionView } from "./x-api.ts";

export type XAction = "reader" | "save" | "remove" | "verify" | "limits" | "check";

export interface XControls extends Pick<
  ReturnType<typeof useXSettings>,
  "patch" | "refreshReader" | "reload"
> {
  readonly view: XSectionView;
  readonly run: RunAction<XAction>;
  readonly running: XAction | null;
}

const FAILED = {
  reader: X_TEXT.failed,
  save: copy.saveUnconfirmed,
  remove: copy.removeUnconfirmed,
  verify: copy.verifyFailed,
  limits: copy.limitsUnconfirmed,
  check: copy.checkUnconfirmed,
};

export function useXActions(patch: XControls["patch"], refresh: XControls["reload"]) {
  const { flow, run: start } = useActionFlow<XAction>(FAILED);
  const run: RunAction<XAction> = useCallback(
    (action, task, unavailable) =>
      start(
        action,
        async () => {
          try {
            return await task();
          } catch (cause) {
            refresh();
            throw cause;
          }
        },
        unavailable,
      ),
    [start, refresh],
  );
  const running = runningAction(flow);
  const pick = useCallback(
    (reader: XReaderChoice) => {
      void run("reader", async () => {
        patch(await saveXReader(reader));
        refresh();
        return { kind: "ok", text: copy.savedReader };
      });
    },
    [run, patch, refresh],
  );
  return { flow, run, running, pick };
}
