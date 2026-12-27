import { useCallback } from "react";

import type { ConnectStartInput } from "../../../src/core/contract/openrouter-contract.ts";
import { useRoute } from "../base/navigate-context.ts";
import type { FieldState } from "../base/use-form.ts";
import { startConnect } from "../data/ai-api.ts";
import type { AiView } from "../data/ai-api.ts";
import { AI_TEXT } from "./ai-text.ts";
import { LEAVING } from "./use-ai-phase.ts";
import type { AiPhase, Outcome } from "./use-ai-phase.ts";

const FAILURE_TEXT = {
  stale: AI_TEXT.connectStale,
  unavailable: AI_TEXT.connectUnavailable,
  failed: AI_TEXT.connectFailed,
} as const;

function failure(text: string): Outcome {
  return { kind: "error", text };
}

async function start(
  input: Readonly<ConnectStartInput>,
): Promise<{ readonly url: string } | { readonly failure: string }> {
  try {
    const started = await startConnect(input);

    return started.kind === "started"
      ? { url: started.authorizationUrl }
      : { failure: FAILURE_TEXT[started.kind] };
  } catch {
    return { failure: FAILURE_TEXT.failed };
  }
}

export function useConnect(
  view: AiView,
  fields: Readonly<{ model: FieldState; key: FieldState }>,
  flow: Readonly<AiPhase>,
): () => void {
  const { run, refuse, clear } = flow;
  const { model, key } = fields;
  const { value: modelValue, fail: failModel } = model;
  const { clear: clearKey } = key;
  const { key: credential, revision } = view;
  const { now, visit } = useRoute();
  const noSealingKey = credential === "no-sealing-key";

  return useCallback(() => {
    if (noSealingKey) {
      refuse(AI_TEXT["secret-missing"]);

      return;
    }

    failModel(null);

    if (modelValue.trim() === "") {
      clear();
      failModel(AI_TEXT.connectModelNeeded);

      return;
    }

    run("connecting", async () => {
      const started = await start({ model: modelValue, revision });

      if ("failure" in started) return failure(started.failure);

      if (now().visit !== visit) return { kind: "ok", text: AI_TEXT.connectReady };

      clearKey();
      window.location.assign(started.url);

      return LEAVING;
    });
  }, [noSealingKey, modelValue, revision, failModel, clearKey, run, refuse, clear, now, visit]);
}
