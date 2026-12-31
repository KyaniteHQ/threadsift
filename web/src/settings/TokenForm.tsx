import { useCallback } from "react";

import { SETTINGS } from "../base/access-text.ts";
import { useFocusOnMount, useSubmit } from "../base/use-form.ts";
import type { FieldState } from "../base/use-form.ts";
import { FORM_CLASS } from "../kit/form-class.ts";
import { GuideLink } from "../kit/SettingParts.tsx";
import { SwapButton } from "../kit/SwapButton.tsx";
import { DEFAULT_BUDGET_TEXT, useBudgetField } from "./BudgetField.tsx";
import { TokenFormFields } from "./TokenFormFields.tsx";
import { useScopes, useTokenCreate } from "./use-token-create.ts";
import type { Attempting, Creating } from "./use-token-create.ts";

const API_GUIDE_URL =
  "https://github.com/KyaniteHQ/threadsift/blob/main/skills/threadsift-api/SKILL.md";

type TokenFormProps = Readonly<
  Pick<Creating, "created" | "reread"> & {
    blocked: boolean;
    creating: (pending: boolean) => void;
    name: FieldState;
    attempt: Attempting;
    refocus: boolean;
  }
>;

export function TokenForm({
  name,
  creating,
  blocked,
  created,
  reread,
  attempt,
  refocus,
}: TokenFormProps) {
  const scopes = useScopes();
  const budget = useBudgetField(DEFAULT_BUDGET_TEXT);
  useFocusOnMount(name.ref, refocus);

  const create = useTokenCreate(name, scopes, budget, { created, reread, ...attempt });
  const run = useCallback(async () => {
    creating(true);
    try {
      await create();
    } finally {
      creating(false);
    }
  }, [create, creating]);
  const { busy, onSubmit } = useSubmit(run, blocked);

  return (
    <form inert={blocked} noValidate className={FORM_CLASS} onSubmit={onSubmit}>
      <TokenFormFields name={name} scopes={scopes} budget={budget} sending={busy} />
      <div>
        <SwapButton
          label={SETTINGS.createToken}
          busyLabel={SETTINGS.creatingToken}
          busy={busy}
          blocked={blocked}
        />
      </div>
      <GuideLink to={API_GUIDE_URL}>{SETTINGS.apiGuide}</GuideLink>
    </form>
  );
}
