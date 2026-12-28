import { useCallback, useId, useRef } from "react";
import type { ComponentProps, RefObject } from "react";

import type { Token } from "../../../src/core/contract/access-wire.ts";
import { groupedNumber } from "../../../src/core/contract/format.ts";
import { SETTINGS } from "../base/access-text.ts";
import { filled } from "../base/filled.ts";
import { ageLabel } from "../base/saved-label.ts";
import { scopeList } from "../base/scope-text.ts";
import { useEscape, useFocusOnMount } from "../base/use-form.ts";
import { Alert } from "../kit/Alert.tsx";
import { ASK, SETTING_ACTIONS, SETTING_NOTE, SETTING_PROBLEM } from "../kit/SettingParts.tsx";
import { DANGER_BUTTON, QUIET_BUTTON } from "../kit/SwapButton.tsx";
import { BudgetEdit } from "./BudgetEdit.tsx";
import type { RowBudget } from "./token-budget.ts";

interface RevokeActions {
  readonly ask: (id: number) => void;
  readonly cancel: (id: number) => void;
  readonly revoke: (id: number) => Promise<void>;
}

interface BudgetActions {
  readonly editBudget: (id: number) => void;
  readonly cancelBudget: (id: number) => void;
  readonly saveBudget: (id: number, dailyBudget: number | null) => Promise<void>;
}

function budgetMeta({ budget }: Token): string {
  return budget.kind === "unlimited"
    ? filled(SETTINGS.budgetUsedUnlimited, { added: groupedNumber(budget.added) })
    : filled(SETTINGS.budgetUsed, {
        added: groupedNumber(budget.added),
        limit: groupedNumber(budget.limit),
      });
}

function usedMeta({ lastUsedAt }: Token, now: number): string {
  return lastUsedAt === null
    ? SETTINGS.neverUsed
    : filled(SETTINGS.lastUsed, { when: ageLabel(lastUsedAt, now) });
}

function Confirm({
  token,
  revoking,
  failure,
  cancel,
  revoke,
}: Readonly<{
  token: Token;
  revoking: boolean;
  failure: string | null;
  cancel: () => void;
  revoke: () => void;
}>) {
  const cancelButton = useRef<HTMLButtonElement>(null);
  const questionId = useId();
  useFocusOnMount(cancelButton);

  useEscape(cancel);

  return (
    <fieldset className={`${ASK} mt-s2 w-full`} aria-labelledby={questionId}>
      <p id={questionId} className="m-0 text-body">
        {filled(SETTINGS.revokeAsk, { name: token.name })}
      </p>
      <p className={SETTING_NOTE}>{SETTINGS.revokeEffect}</p>
      <div className={SETTING_ACTIONS}>
        <button
          type="button"
          className={DANGER_BUTTON}
          aria-disabled={revoking ? true : undefined}
          onClick={revoke}
        >
          {SETTINGS.revokeConfirm}
        </button>
        <button
          ref={cancelButton}
          type="button"
          className={QUIET_BUTTON}
          aria-disabled={revoking ? true : undefined}
          onClick={cancel}
        >
          {SETTINGS.cancel}
        </button>
      </div>
      <Alert text={failure} />
    </fieldset>
  );
}

function useRowActions(
  id: number,
  { ask, cancel, revoke }: Readonly<RevokeActions>,
  { editBudget, cancelBudget, saveBudget }: Readonly<BudgetActions>,
) {
  const askThis = useCallback(() => {
    ask(id);
  }, [ask, id]);

  const cancelThis = useCallback(() => {
    cancel(id);
  }, [cancel, id]);

  const revokeThis = useCallback(() => {
    void revoke(id);
  }, [revoke, id]);

  const editThis = useCallback(() => {
    editBudget(id);
  }, [editBudget, id]);

  const cancelBudgetOfThis = useCallback(() => {
    cancelBudget(id);
  }, [cancelBudget, id]);

  const saveBudgetOfThis = useCallback(
    (dailyBudget: number | null) => {
      void saveBudget(id, dailyBudget);
    },
    [saveBudget, id],
  );

  return { askThis, cancelThis, revokeThis, editThis, cancelBudgetOfThis, saveBudgetOfThis };
}

function useRowFocus(revoke: boolean, budget: boolean) {
  const budgetButton = useRef<HTMLButtonElement>(null);
  const revokeButton = useRef<HTMLButtonElement>(null);
  useFocusOnMount(revokeButton, revoke);
  useFocusOnMount(budgetButton, budget);

  return { budgetButton, revokeButton };
}

function Controls({
  token,
  markId,
  revoking,
  edit,
  ask,
  budgetRef,
  revokeRef,
}: Readonly<{
  token: Token;
  markId: string | undefined;
  revoking: boolean;
  edit: () => void;
  ask: () => void;
  budgetRef: RefObject<HTMLButtonElement | null>;
  revokeRef: RefObject<HTMLButtonElement | null>;
}>) {
  return (
    <div className={SETTING_ACTIONS}>
      <button
        type="button"
        ref={budgetRef}
        className={QUIET_BUTTON}
        aria-label={filled(SETTINGS.budgetChangeNamed, { name: token.name })}
        onClick={edit}
      >
        {SETTINGS.budgetChange}
      </button>
      <button
        type="button"
        ref={revokeRef}
        className={QUIET_BUTTON}
        aria-label={filled(SETTINGS.revokeNamed, { name: token.name })}
        aria-describedby={markId}
        aria-disabled={revoking ? true : undefined}
        onClick={ask}
      >
        {SETTINGS.revoke}
      </button>
    </div>
  );
}

function Aside({
  token,
  markId,
  asking,
  revoking,
  failure,
  budget,
  revokeActions,
  budgetActions,
  budgetRef,
  revokeRef,
}: Pick<
  ComponentProps<typeof Controls>,
  "token" | "markId" | "revoking" | "budgetRef" | "revokeRef"
> &
  Readonly<{
    asking: boolean;
    failure: string | null;
    budget: RowBudget;
    revokeActions: RevokeActions;
    budgetActions: BudgetActions;
  }>) {
  const { askThis, cancelThis, revokeThis, editThis, cancelBudgetOfThis, saveBudgetOfThis } =
    useRowActions(token.id, revokeActions, budgetActions);

  if (asking) {
    return (
      <Confirm
        token={token}
        revoking={revoking}
        failure={failure}
        cancel={cancelThis}
        revoke={revokeThis}
      />
    );
  }

  return budget === "idle" ? (
    <Controls
      token={token}
      markId={markId}
      revoking={revoking}
      edit={editThis}
      ask={askThis}
      budgetRef={budgetRef}
      revokeRef={revokeRef}
    />
  ) : (
    <BudgetEdit
      token={token}
      saving={budget === "saving"}
      failed={budget === "failed"}
      save={saveBudgetOfThis}
      cancel={cancelBudgetOfThis}
    />
  );
}

function Facts({
  token,
  now,
  markId,
}: Readonly<{ token: Token; now: number; markId: string | undefined }>) {
  return (
    <div className="min-w-0 flex-1 basis-[14rem]">
      <p className="m-0 text-body font-control wrap-anywhere">
        <bdi>{token.name}</bdi>
      </p>
      {"kind" in token.scopes ? (
        <p className={SETTING_PROBLEM}>{SETTINGS.scopesNone}</p>
      ) : (
        <p className={SETTING_NOTE}>{scopeList(token.scopes)}</p>
      )}
      <p className={SETTING_NOTE}>{usedMeta(token, now)}</p>
      <p className={SETTING_NOTE}>{budgetMeta(token)}</p>
      {markId === undefined ? null : (
        <p id={markId} className={SETTING_NOTE}>
          {SETTINGS.tokenFromFailedAttempt}
        </p>
      )}
      <output className="fld-err">
        {token.budget.kind === "spent" ? SETTINGS.budgetSpent : null}
      </output>
    </div>
  );
}

export function TokenRow({
  token,
  marked,
  now,
  asking,
  revoking,
  failure,
  focusRevoke,
  focusBudget,
  budget,
  revokeActions,
  budgetActions,
}: Pick<
  ComponentProps<typeof Aside>,
  "token" | "asking" | "revoking" | "failure" | "budget" | "revokeActions" | "budgetActions"
> &
  Readonly<{ marked: boolean; now: number; focusRevoke: boolean; focusBudget: boolean }>) {
  const { budgetButton, revokeButton } = useRowFocus(
    focusRevoke && !asking,
    focusBudget && budget === "idle",
  );
  const markId = useId();
  const mark = marked ? markId : undefined;

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-s5 py-s2">
      <Facts token={token} now={now} markId={mark} />
      <Aside
        token={token}
        markId={mark}
        asking={asking}
        revoking={revoking}
        failure={failure}
        budget={budget}
        revokeActions={revokeActions}
        budgetActions={budgetActions}
        budgetRef={budgetButton}
        revokeRef={revokeButton}
      />
    </li>
  );
}
