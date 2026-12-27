import { useCallback, useMemo } from "react";

import { isRestoring } from "../base/unavailable.ts";
import type { Restoring } from "../base/unavailable.ts";
import { outcomeOf, useActionFlow } from "../kit/use-settings-action.ts";
import type { LostAnswer } from "../kit/use-settings-action.ts";

export function useSaveOnPick<Value, View extends object>({
  save,
  changed,
  texts: { failed, restoring },
}: Readonly<{
  save: (value: Value) => Promise<View | Restoring>;
  changed: (view: View) => void;
  texts: Readonly<{ failed: LostAnswer; restoring: string }>;
}>) {
  const { flow, run } = useActionFlow(useMemo(() => ({ save: failed }), [failed]));

  const pick = useCallback(
    (value: Value) => {
      void run("save", async () => {
        const saved = await save(value);

        if (isRestoring(saved)) return { kind: "error", text: restoring };

        changed(saved);

        return null;
      });
    },
    [changed, restoring, run, save],
  );

  const outcome = outcomeOf(flow);

  return {
    busy: flow.kind === "running",
    error: outcome?.kind === "error" ? outcome.text : null,
    pick,
  };
}
