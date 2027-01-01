import { useCallback } from "react";

import type { AiRefused } from "../../../src/core/contract/ai-contract.ts";
import type {
  VerifiedDigest,
  VerifyRefused,
} from "../../../src/core/contract/ai-settings-contract.ts";
import { GROK_BOT_PROVIDER } from "../../../src/core/contract/provider-families.ts";
import type { CliProvider, Provider } from "../../../src/core/contract/provider-families.ts";
import { filled } from "../base/filled.ts";
import { saveAiSettings, verifyAi } from "../data/ai-api.ts";
import type { AiView } from "../data/ai-api.ts";
import { outcomeOf, runningAction, useAction, useActionFlow } from "../kit/use-settings-action.ts";
import type { Outcome, Task } from "../kit/use-settings-action.ts";
import { lacksCustomChoice, settingsInput } from "./ai-form-input.ts";
import { AI_TEXT, rejectedSentence, signedOutSentence, unavailableSentence } from "./ai-text.ts";
import { useAiFields } from "./use-ai-fields.ts";

type AiOutcome = Outcome & { readonly digest?: VerifiedDigest };

const FAILED = { save: AI_TEXT.saveFailed, verify: AI_TEXT.verifyFailed } as const;

type RefusalText = Readonly<Partial<Record<VerifyRefused["reason"], string>>>;

const GROK_BOT_REFUSAL_TEXT: RefusalText = {
  timeout: AI_TEXT.botTimeout,
  unreachable: AI_TEXT.botUnreachable,
  "not-configured": AI_TEXT.grokBotFirst,
};

function cliRefusalText(provider: CliProvider, levels: ReadonlyArray<string> = []): RefusalText {
  return {
    "wrong-key": rejectedSentence(provider),
    "not-configured": signedOutSentence(provider),
    ...(levels.length === 0
      ? null
      : { "invalid-effort": filled(AI_TEXT.invalidEffort, { levels: levels.join(", ") }) }),
  };
}

function refusalText({ reason, levels }: AiRefused | VerifyRefused, provider: Provider): string {
  const own =
    provider === GROK_BOT_PROVIDER ? GROK_BOT_REFUSAL_TEXT : cliRefusalText(provider, levels);

  return own[reason] ?? AI_TEXT[reason];
}

const GROK_BOT_UNREADY_TEXT = {
  "secret-missing": AI_TEXT["secret-missing"],
  unreadable: AI_TEXT.grokBotKeyUnreadable,
  "not-configured": AI_TEXT.grokBotFirst,
} as const;

function failureText(
  response: Extract<Awaited<ReturnType<typeof saveAiSettings>>, { readonly kind: string }>,
  provider: Provider,
): string {
  switch (response.kind) {
    case "refused":
      return refusalText(response, provider);
    case "restoring":
      return AI_TEXT.saveRestoring;
    case "grok-bot-unready":
      return GROK_BOT_UNREADY_TEXT[response.code];
    default:
      return response satisfies never;
  }
}

function verifiedText(models: ReadonlyArray<string> = []): string {
  return models.length === 0
    ? AI_TEXT.verified
    : filled(AI_TEXT.verifiedBy, { model: models.join(", ") });
}

function verifyOutcome(
  response: Awaited<ReturnType<typeof verifyAi>>,
  provider: Provider,
): AiOutcome {
  switch (response.kind) {
    case "done":
      return { kind: "ok", text: verifiedText(response.answeredBy), digest: response.digest };
    case "refused":
      return { kind: "error", text: refusalText(response, provider) };
    case "restoring":
      return { kind: "error", text: AI_TEXT.verifyRestoring };
    default:
      return response satisfies never;
  }
}

function unreadyText(
  { signedIn, sealingKey }: Readonly<AiView>,
  provider: Provider,
): string | null {
  if (provider === GROK_BOT_PROVIDER) return sealingKey ? null : AI_TEXT["secret-missing"];

  return signedIn.includes(provider) ? null : signedOutSentence(provider);
}

function verifyUnavailable(view: Readonly<AiView>): string | null {
  const { settings } = view;

  if (settings === null) return AI_TEXT["not-configured"];

  const missing = view.unavailable.find((entry) => entry.provider === settings.provider);

  return missing === undefined
    ? unreadyText(view, settings.provider)
    : unavailableSentence(missing);
}

function useVerify({ settings }: AiView): Task<AiOutcome> {
  const provider = settings?.provider;

  return useCallback(
    async () => (provider === undefined ? null : verifyOutcome(await verifyAi(), provider)),
    [provider],
  );
}

function useSave(fields: ReturnType<typeof useAiFields>, saved: (view: AiView) => void): Task {
  return useCallback(async () => {
    if (lacksCustomChoice(fields)) {
      fields.model.fail(AI_TEXT.customMissing);

      return null;
    }

    const response = await saveAiSettings(settingsInput(fields));

    if ("kind" in response) return { kind: "error", text: failureText(response, fields.provider) };

    saved(response);

    return { kind: "ok", text: AI_TEXT.saved };
  }, [fields, saved]);
}

export function useAiForm(view: AiView, saved: (value: AiView) => void) {
  const { flow, run } = useActionFlow<"save" | "verify", AiOutcome>(FAILED);
  const fields = useAiFields(view);
  const saveReason = unreadyText(view, fields.provider);
  const verifyReason = verifyUnavailable(view);
  const outcome: AiOutcome | null = outcomeOf(flow);

  return {
    fields,
    running: runningAction(flow),
    outcome,
    saveReason,
    verifyReason,
    submit: useAction({
      run,
      action: "save",
      unavailable: saveReason,
      task: useSave(fields, saved),
    }),
    verifyNow: useAction({
      run,
      action: "verify",
      unavailable: verifyReason,
      task: useVerify(view),
    }),
  };
}
