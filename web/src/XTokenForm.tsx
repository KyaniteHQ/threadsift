import { SECRET_INPUT_MAX } from "../../src/core/contract/secret-input.ts";
import {
  X_API_USAGE_READ_MICROS,
  XApiTokenInputSchema,
} from "../../src/core/contract/x-api-contract.ts";
import { filled } from "./filled.ts";
import { FormField } from "./FormField.tsx";
import { GITHUB_TEXT } from "./github-text.ts";
import { SettingsActions, SettingsForm } from "./SettingsForm.tsx";
import { useField } from "./use-form.ts";
import { useActionButtons, useAction } from "./use-settings-action.ts";
import type { XControls } from "./x-api-form.ts";
import { X_API_TEXT as copy, USD, xAmount, VERIFY_REFUSALS } from "./x-api-text.ts";
import {
  X_API_SETTINGS,
  fetchXSettings,
  xSettingsAfterToken,
  removeXToken,
  saveXToken,
  verifyXToken,
} from "./x-api.ts";

const TOKEN_STATE = {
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
  save: { label: copy.saveToken, busyLabel: GITHUB_TEXT.saving },
  verify: { label: copy.verifyToken, busyLabel: GITHUB_TEXT.verifying },
  remove: { label: copy.removeToken, busyLabel: GITHUB_TEXT.removing },
} as const;

function verifyUnavailable(spend: XControls["view"]["spend"]) {
  if (spend.token !== "saved") return copy.noVerify;
  return spend.dayLimitMicros - spend.today.micros < X_API_USAGE_READ_MICROS
    ? filled(copy.dayFull, { cost: xAmount(X_API_USAGE_READ_MICROS) })
    : null;
}

function useTokenForm({ view, changed, run }: Readonly<XControls>) {
  const token = useField();
  const { spend } = view;
  const cost = xAmount(X_API_USAGE_READ_MICROS);
  const saveReason = spend.secretReady ? null : copy.missingSecret;
  const verifyReason = saveReason ?? verifyUnavailable(spend);
  const save = useAction({
    run,
    action: "save",
    unavailable: saveReason,
    task: async () => {
      const input = XApiTokenInputSchema.safeParse({ token: token.value });
      if (!input.success) {
        token.fail(GITHUB_TEXT.invalidToken);
        return null;
      }
      const result = await saveXToken(input.data.token);
      if ("kind" in result) return { kind: "error", text: copy.missingSecret };
      token.clear();
      token.fail(null);
      changed(await xSettingsAfterToken(result));
      return { kind: "ok", text: GITHUB_TEXT.saved };
    },
  });
  const remove = useAction({
    run,
    action: "remove",
    unavailable: spend.token === "none" ? TOKEN_STATE.none : null,
    task: async () => {
      const result = await removeXToken();
      token.clear();
      token.fail(null);
      changed(await xSettingsAfterToken(result));
      return { kind: "ok", text: GITHUB_TEXT.removed };
    },
  });
  const verify = useVerify(run, changed, verifyReason);
  const buttons = useActionButtons({
    check: "verify",
    labels: LABELS,
    unavailable: {
      save: saveReason,
      verify: verifyReason,
      remove: spend.token === "none" ? TOKEN_STATE.none : null,
    },
    showReason: true,
    press: { check: verify, remove },
  });
  return { token, state: TOKEN_STATE[spend.token], cost, save, buttons };
}

function useVerify(
  run: XControls["run"],
  changed: XControls["changed"],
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
        changed(await fetchXSettings());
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
