import { SECRET_INPUT_MAX } from "../../src/core/contract/secret-input.ts";
import {
  X_API_USAGE_READ_MICROS,
  maxSpendBefore,
  XApiTokenInputSchema,
} from "../../src/core/contract/x-api-contract.ts";
import { credentialReasons } from "./credential-reasons.ts";
import { filled } from "./filled.ts";
import { FormField } from "./FormField.tsx";
import { SettingsActions, SettingsForm } from "./SettingsForm.tsx";
import { useField } from "./use-form.ts";
import { useActionButtons, useAction } from "./use-settings-action.ts";
import type { XControls } from "./x-api-form.ts";
import { X_API_TEXT as copy, USD, xAmount, VERIFY_REFUSALS } from "./x-api-text.ts";
import { X_API_SETTINGS, removeXToken, saveXToken, verifyXToken } from "./x-api.ts";

const TOKEN_STATE = {
  "no-sealing-key": copy.tokenNoSealingKey,
  none: copy.tokenNone,
  saved: copy.tokenSaved,
  unreadable: copy.tokenUnreadable,
};
const TOKEN_KIND = {
  name: "token",
  type: "password",
  required: true,
  autoComplete: "off",
  maxLength: SECRET_INPUT_MAX,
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
  removeNothing: TOKEN_STATE.none,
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

function useTokenForm({ view, patch, refreshReader, reload, run }: Readonly<XControls>) {
  const token = useField();
  const { spend } = view;
  const cost = xAmount(X_API_USAGE_READ_MICROS);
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
    showReason: true,
    press: { check: verify, remove },
  });
  return { token, state: TOKEN_STATE[spend.token], cost, save, buttons };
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

export function XTokenForm(props: Readonly<XControls>) {
  const { token, state, cost, save, buttons } = useTokenForm(props);
  const { running } = props;
  return (
    <SettingsForm action={X_API_SETTINGS} busy={running !== null} submit={save}>
      <FormField field={token} label={copy.tokenLabel} kind={TOKEN_KIND} help={state} />
      <p className="fld-help">{filled(copy.verifyCost, { cost })}</p>
      <SettingsActions running={running} buttons={buttons} />
    </SettingsForm>
  );
}
