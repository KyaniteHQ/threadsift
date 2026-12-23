import {
  X_API_USAGE_READ_MICROS,
  maxSpendBefore,
  XApiTokenInputSchema,
} from "../../src/core/contract/x-api-contract.ts";
import { credentialReasons } from "./credential-reasons.ts";
import { filled } from "./filled.ts";
import { useField } from "./use-form.ts";
import { useActionButtons, useAction } from "./use-settings-action.ts";
import type { XControls } from "./x-api-form.ts";
import { X_API_TEXT as copy, USD, xAmount, VERIFY_REFUSALS } from "./x-api-text.ts";
import { removeXToken, saveXToken, verifyXToken } from "./x-api.ts";

export const X_TOKEN_PROBLEM_ID = "x-token-problem";

const TOKEN_PROBLEMS = {
  "no-sealing-key": copy.missingSecret,
  none: null,
  saved: null,
  unreadable: copy.tokenUnreadable,
} as const;

const LABELS = {
  save: { label: copy.saveToken, busyLabel: copy.savingToken },
  verify: { label: copy.verifyToken, busyLabel: copy.verifyingToken },
  remove: { label: copy.removeToken, busyLabel: copy.removingToken },
} as const;

const WORDS = {
  noSealingKey: copy.missingSecret,
  noCredential: copy.noVerify,
  unreadable: copy.noVerify,
  removeNothing: copy.tokenNone,
} as const;

function verifyUnavailable(spend: XControls["view"]["spend"], credentialReason: string | null) {
  if (credentialReason !== null) return credentialReason;
  return spend.today.micros > maxSpendBefore(spend.dayLimitMicros, X_API_USAGE_READ_MICROS)
    ? filled(copy.dayFull, { cost: xAmount(X_API_USAGE_READ_MICROS) })
    : null;
}

function useTokenSave(
  token: ReturnType<typeof useField>,
  {
    patch,
    refreshReader,
    reload,
    run,
  }: Readonly<Pick<XControls, "patch" | "refreshReader" | "reload" | "run">>,
  saveReason: string | null,
) {
  return useAction({
    run,
    action: "save",
    unavailable: saveReason,
    task: async () => {
      const input = XApiTokenInputSchema.safeParse({ token: token.value });
      if (!input.success) {
        token.fail(copy.invalidToken);
        return null;
      }
      token.clear();
      token.fail(null);
      let result;
      try {
        result = await saveXToken(input.data.token);
      } catch {
        reload();
        return { kind: "error", text: copy.saveUnconfirmed };
      }
      if ("kind" in result) return { kind: "error", text: copy.missingSecret };
      patch({ spend: result });
      void refreshReader();
      return { kind: "ok", text: copy.savedToken };
    },
  });
}

export function useXTokenForm({ view, patch, refreshReader, reload, run }: Readonly<XControls>) {
  const token = useField();
  const { spend } = view;
  const problem = TOKEN_PROBLEMS[spend.token];
  const reasons = credentialReasons(spend.token, WORDS);
  const { save: saveReason, remove: removeReason } = reasons;
  const verifyReason = verifyUnavailable(spend, reasons.verify);
  const save = useTokenSave(token, { patch, refreshReader, reload, run }, saveReason);
  const remove = useAction({
    run,
    action: "remove",
    unavailable: removeReason,
    task: async () => {
      const result = await removeXToken();
      token.clear();
      token.fail(null);
      patch({ spend: result });
      void refreshReader();
      return { kind: "ok", text: copy.removedToken };
    },
  });
  const verify = useVerify(run, reload, verifyReason);
  const buttons = useActionButtons({
    check: "verify",
    labels: LABELS,
    unavailable: {
      save: saveReason,
      verify: verifyReason,
      remove: removeReason,
    },
    explainedBy: problem === null ? undefined : X_TOKEN_PROBLEM_ID,
    checkTip: filled(copy.verifyCost, { cost: xAmount(X_API_USAGE_READ_MICROS) }),
    press: { check: verify, remove },
  });
  return { token, problem, save, buttons };
}

function useVerify(
  run: XControls["run"],
  refresh: XControls["reload"],
  verifyReason: string | null,
) {
  return useAction({
    run,
    action: "verify",
    unavailable: verifyReason,
    task: async () => {
      try {
        const result = await verifyXToken();
        return result.kind === "verified"
          ? { kind: "ok", text: filled(copy.verified, { balance: USD.format(result.balanceUsd) }) }
          : { kind: "error", text: VERIFY_REFUSALS[result.reason] };
      } finally {
        refresh();
      }
    },
  });
}
