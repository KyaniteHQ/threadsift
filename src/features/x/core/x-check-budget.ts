export const CHECK_QUERIES = 400;

export const WITHDRAWALS_PER_INVOCATION = 100;

export const WITHDRAWAL_QUERIES = 3;

export interface Budget {
  readonly queries: () => number;
  readonly withdrawals: () => number;
  readonly spend: (queries: number, withdrawals?: number) => boolean;
}

export function invocationBudget(queries: number = CHECK_QUERIES): Budget {
  let left = queries;
  let room = WITHDRAWALS_PER_INVOCATION;

  return {
    queries: () => left,
    withdrawals: () => room,
    spend: (spent, withdrawn = 0) => {
      if (spent > left || withdrawn > room) return false;

      left -= spent;
      room -= withdrawn;

      return true;
    },
  };
}

export function withdrawalsWithin(budget: Budget, reserve: number): number {
  const affordable = Math.floor((budget.queries() - reserve) / WITHDRAWAL_QUERIES);

  return Math.max(0, Math.min(budget.withdrawals(), affordable));
}
