import { DAY_MS } from "../../src/core/contract/time-units.ts";

const X_DAYS_AGO = 2;

export const RUN_AT = Date.now();

export const X_POSTED_AT = RUN_AT - X_DAYS_AGO * DAY_MS;

const yearOf = (at: number) => new Date(at).getUTCFullYear();

export function requireSameYear(): void {
  if (yearOf(Date.now()) !== yearOf(RUN_AT)) {
    throw new Error("The UTC year changed during capture. Run the tool again.");
  }
}

export function requireDaysInYear(): void {
  requireSameYear();
  if (yearOf(X_POSTED_AT) !== yearOf(RUN_AT)) {
    throw new Error(
      `The Reader labels a post from ${String(X_DAYS_AGO)} days ago as "${String(X_DAYS_AGO)}d ago" only inside the current year. Run the tool again after January ${String(X_DAYS_AGO)} (UTC).`,
    );
  }
}
