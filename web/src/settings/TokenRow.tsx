import { useCallback, useId, useRef } from "react";

import type { Token } from "../../../src/core/contract/access-wire.ts";
import { groupedNumber } from "../../../src/core/contract/format.ts";
import { SETTINGS } from "../base/access-text.ts";
import { filled } from "../base/filled.ts";
import { watchFocus } from "../base/focus-watch.ts";
import { ageLabel } from "../base/saved-label.ts";
import { scopeList } from "../base/scope-text.ts";
import { revokeToken } from "../data/access-api.ts";
import { TEXT_BUTTON_CLASS } from "../kit/button-class.ts";
import { ConfirmAction } from "../kit/ConfirmAction.tsx";
import { LINE_CLASS, NOTE_CLASS, PROBLEM_CLASS } from "../kit/form-class.ts";
import { useInlineForm } from "../kit/use-inline-form.ts";
import { BudgetEdit } from "./BudgetEdit.tsx";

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

function Facts({
  token,
  marked,
  now,
  nameId,
}: Readonly<{ token: Token; marked: boolean; now: number; nameId: string }>) {
  const { name, scopes, budget } = token;
  const unreadable = "kind" in scopes;
  const facts = [
    ...(unreadable ? [] : [scopeList(scopes)]),
    usedMeta(token, now),
    budgetMeta(token),
    ...(marked ? [SETTINGS.tokenFromFailedAttempt] : []),
  ];

  return (
    <div className="min-w-0 flex-1 basis-full md:basis-field">
      <p id={nameId} className="font-ctl wrap-anywhere">
        <bdi>{name}</bdi>
      </p>
      <p className={NOTE_CLASS}>{facts.join(". ")}</p>
      {unreadable ? <p className={PROBLEM_CLASS}>{SETTINGS.scopesNone}</p> : null}
      <output className={`${PROBLEM_CLASS} block`}>
        {budget.kind === "spent" ? SETTINGS.budgetSpent : null}
      </output>
    </div>
  );
}

function useRevoke(id: number, removed: (id: number) => void, focusEmpty: () => void) {
  const row = useRef<HTMLLIElement>(null);

  const revoke = useCallback(async () => {
    const next = row.current?.nextElementSibling ?? row.current?.previousElementSibling;
    const focus = watchFocus();

    await revokeToken(id).finally(focus.stop);
    removed(id);

    if (!focus.unmoved()) return;

    if (next) next.querySelector("button")?.focus();
    else focusEmpty();
  }, [focusEmpty, id, removed]);

  return { row, revoke };
}

export interface RowActions {
  readonly removed: (id: number) => void;
  readonly changed: (token: Token) => void;
  readonly reread: () => void;
  readonly focusEmpty: () => void;
}

export function TokenRow({
  token,
  marked,
  now,
  actions: { removed, changed, reread, focusEmpty },
}: Readonly<{ token: Token; marked: boolean; now: number; actions: RowActions }>) {
  const { id, name } = token;
  const nameId = useId();
  const budget = useInlineForm();
  const { row, revoke } = useRevoke(id, removed, focusEmpty);

  return (
    <li ref={row} className={LINE_CLASS}>
      <Facts token={token} marked={marked} now={now} nameId={nameId} />
      {budget.shown ? (
        <BudgetEdit token={token} changed={changed} reread={reread} close={budget.close} />
      ) : (
        <>
          <button
            type="button"
            ref={budget.opener}
            className={TEXT_BUTTON_CLASS}
            aria-label={filled(SETTINGS.budgetChangeNamed, { name })}
            onClick={budget.show}
          >
            {SETTINGS.budgetChange}
          </button>
          <ConfirmAction
            label={SETTINGS.revoke}
            about={nameId}
            question={filled(SETTINGS.revokeAsk, { name })}
            busyLabel={SETTINGS.revoking}
            failure={filled(SETTINGS.revokeFailed, { name })}
            act={revoke}
          />
        </>
      )}
    </li>
  );
}
