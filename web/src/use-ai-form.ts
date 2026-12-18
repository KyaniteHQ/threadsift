import { useCallback } from "react";

import type { AiRefused } from "../../src/core/contract/ai-contract.ts";
import {
  keyOptional,
  GROK_BOT_PROVIDER,
  PROVIDERS,
  isCliProvider,
  isKeyless,
  keyApplies,
} from "../../src/core/contract/provider-families.ts";
import type { Provider } from "../../src/core/contract/provider-families.ts";
import { holdsSavedKey, saveAiSettings, verifyAi } from "./ai-api.ts";
import type { AiView } from "./ai-api.ts";
import { modelRefusal, settingsInput } from "./ai-form-input.ts";
import {
  AI_TEXT,
  CLI_TEXT,
  redirectText,
  rejectedSentence,
  signedOutSentence,
  unavailableSentence,
} from "./ai-text.ts";
import { filled } from "./filled.ts";
import { effortToSend } from "./model-levels.ts";
import { useAiFields } from "./use-ai-fields.ts";
import { useAiPhase } from "./use-ai-phase.ts";
import type { AiPhase, Outcome } from "./use-ai-phase.ts";
import { useConnect } from "./use-connect.ts";

function refusalText(refusal: AiRefused, provider: Provider, publicOnly: boolean): string {
  if (refusal.reason === "invalid-effort" && !isCliProvider(provider)) return AI_TEXT.effortRefused;

  if (refusal.reason === "invalid-effort") {
    return refusal.levels !== undefined && refusal.levels.length > 0
      ? filled(AI_TEXT.invalidEffort, { levels: refusal.levels.join(", ") })
      : AI_TEXT.noEfforts;
  }

  if (isCliProvider(provider) && refusal.reason === "wrong-key") return rejectedSentence(provider);

  if (provider === GROK_BOT_PROVIDER && refusal.reason === "timeout") return AI_TEXT.botTimeout;

  if (provider === GROK_BOT_PROVIDER && refusal.reason === "wrong-key") return AI_TEXT.botWrongKey;

  if (provider === GROK_BOT_PROVIDER && refusal.reason === "unreachable") {
    return AI_TEXT.botUnreachable;
  }

  if (provider === GROK_BOT_PROVIDER && refusal.reason === "refused") return AI_TEXT.botRefused;

  if (refusal.reason === "cli-not-started") {
    return isCliProvider(provider)
      ? CLI_TEXT[provider].notStarted
      : AI_TEXT["provider-unavailable"];
  }

  if (isCliProvider(provider) && refusal.reason === "not-configured") {
    return signedOutSentence(provider);
  }

  if (provider === GROK_BOT_PROVIDER && refusal.reason === "not-configured") {
    return AI_TEXT.grokBotFirst;
  }

  if (refusal.reason === "redirected") return redirectText(provider);

  if (publicOnly && refusal.reason === "refused") return AI_TEXT.refusedPublic;

  return AI_TEXT[refusal.reason];
}

const GROK_BOT_UNREADY_TEXT = {
  "secret-missing": AI_TEXT["secret-missing"],
  unreadable: AI_TEXT.grokBotKeyUnreadable,
  "not-configured": AI_TEXT.grokBotFirst,
} as const;

function failureText(
  response: Extract<Awaited<ReturnType<typeof saveAiSettings>>, { readonly kind: string }>,
  provider: Provider,
  publicOnly: boolean,
): string {
  switch (response.kind) {
    case "refused":
      return refusalText(response, provider, publicOnly);
    case "restoring":
      return AI_TEXT.saveRestoring;
    case "grok-bot-unready":
      return GROK_BOT_UNREADY_TEXT[response.code];
    default: {
      const exhaustive: never = response;

      return exhaustive;
    }
  }
}

function verifyOutcome(
  response: Awaited<ReturnType<typeof verifyAi>>,
  provider: Provider,
  publicOnly: boolean,
): Outcome {
  switch (response.kind) {
    case "done":
      return { kind: "ok", text: AI_TEXT.verified, digest: response.digest };
    case "refused":
      return { kind: "error", text: refusalText(response, provider, publicOnly) };
    case "restoring":
      return { kind: "error", text: AI_TEXT.verifyRestoring };
    default: {
      const exhaustive: never = response;

      return exhaustive;
    }
  }
}

export function isSignedOut(view: AiView, provider: Provider): boolean {
  return isCliProvider(provider) && !view.signedIn.includes(provider);
}

function signedOutText(view: Readonly<AiView>, provider: Provider): string | null {
  return isCliProvider(provider) && isSignedOut(view, provider)
    ? signedOutSentence(provider)
    : null;
}

function saveUnavailable(
  view: Readonly<AiView>,
  provider: Provider,
  { needsSecret }: Readonly<{ needsSecret: boolean }>,
): string | null {
  if (needsSecret && !isKeyless(provider) && view.key === "no-sealing-key") {
    return AI_TEXT["secret-missing"];
  }

  return signedOutText(view, provider);
}

export function verifyUnavailable(view: Readonly<AiView>): string | null {
  const { settings } = view;

  if (settings === null) return AI_TEXT["not-configured"];

  const missing = view.unavailable.find((entry) => entry.provider === settings.provider);

  if (missing !== undefined) return unavailableSentence(missing);

  if (view.key === "unreadable") return AI_TEXT.keyUnreadable;

  return saveUnavailable(view, settings.provider, {
    needsSecret:
      settings.family !== "http" || !keyOptional(settings.provider) || holdsSavedKey(view),
  });
}

function useVerify(view: AiView, { run, refuse }: Readonly<Pick<AiPhase, "run" | "refuse">>) {
  const unavailable = verifyUnavailable(view);
  const provider = view.settings?.provider;

  const verifyNow = useCallback(() => {
    if (unavailable !== null) {
      refuse(unavailable);

      return;
    }

    if (provider === undefined) return;

    run(provider === GROK_BOT_PROVIDER ? "waiting" : "verifying", async () =>
      verifyOutcome(await verifyAi(), provider, view.publicOnly),
    );
  }, [unavailable, provider, view.publicOnly, run, refuse]);

  return { verifyNow, verifyReason: unavailable };
}

export type SavedKey = "applies" | "changed" | "unreadable" | "none";

function savedKeyOf(
  view: Readonly<AiView>,
  form: Readonly<{ provider: Provider; baseUrl: string }>,
): SavedKey {
  const { settings } = view;

  if (settings?.family !== "http" || !holdsSavedKey(view)) return "none";

  const family = PROVIDERS[form.provider];
  const baseUrl = "baseUrl" in family.fields ? form.baseUrl : family.url;

  if (!keyApplies(settings, { provider: form.provider, baseUrl })) return "changed";

  return view.key === "unreadable" ? "unreadable" : "applies";
}

function useSave(
  view: AiView,
  fields: ReturnType<typeof useAiFields>,
  unavailable: string | null,
  { run, refuse, clear }: Readonly<Pick<AiPhase, "run" | "refuse" | "clear">>,
  saved: (view: AiView) => void,
) {
  const {
    provider,
    key: { clear: clearKey },
  } = fields;
  const submit = useCallback(() => {
    if (unavailable !== null) {
      refuse(unavailable);

      return;
    }

    const refusal = modelRefusal(fields);

    if (refusal !== null) {
      clear();
      fields.model.fail(refusal);

      return;
    }

    const sentEffort = effortToSend(fields);

    run("saving", async (): Promise<Outcome> => {
      const response = await saveAiSettings(settingsInput(fields));

      if ("kind" in response) {
        return { kind: "error", text: failureText(response, provider, view.publicOnly) };
      }

      saved(response);
      fields.effort.set(sentEffort);
      clearKey();

      return { kind: "ok", text: AI_TEXT.saved };
    });
  }, [unavailable, refuse, clear, run, fields, provider, view.publicOnly, clearKey, saved]);

  return submit;
}

export function useAiForm(view: AiView, saved: (value: AiView) => void) {
  const flow = useAiPhase();
  const fields = useAiFields(view, flow.stayOnPage);
  const { provider, baseUrl } = fields;

  const { verifyNow, verifyReason } = useVerify(view, flow);
  const connect = useConnect(view, fields, flow);
  const savedKey = savedKeyOf(view, { provider, baseUrl: baseUrl.value });
  const savedAddress = view.settings?.family === "http" ? view.settings.baseUrl : "";
  const keyAtSavedAddress = savedKeyOf(view, { provider, baseUrl: savedAddress });
  const unavailable = saveUnavailable(view, provider, {
    needsSecret: !keyOptional(provider) || fields.sendable !== "" || savedKey === "applies",
  });

  const submit = useSave(view, fields, unavailable, flow, saved);

  return {
    fields,
    phase: flow.phase,
    outcome: flow.outcome,
    notice: flow.notice,
    savedKey,
    keyAtSavedAddress,
    submit,
    verifyNow,
    saveReason: unavailable,
    verifyReason,
    connect,
  };
}
