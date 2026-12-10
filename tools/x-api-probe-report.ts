import {
  ASSUMPTIONS,
  PRICE_MICROS,
  billedPostsOf,
  capsRecord,
  costOf,
  totalOf,
  usd,
} from "./x-api-probe-cost.ts";
import type { Billed, Counts } from "./x-api-probe-cost.ts";
import type { Reading } from "./x-api-probe-count.ts";
import type { Config } from "./x-api-probe-input.ts";
import { BALANCE_SETTLE_MS, worstOf } from "./x-api-probe-plan.ts";
import type { PlannedRequest } from "./x-api-probe-plan.ts";
import { usageFailureRuleOf, usageQuestionOf } from "./x-api-probe-usage-rule.ts";

export type Ending =
  | { readonly kind: "completed" }
  | { readonly kind: "cap"; readonly label: string }
  | { readonly kind: "low-balance"; readonly balanceUsd: string; readonly needUsd: string }
  | { readonly kind: "balance-unread"; readonly label: string }
  | { readonly kind: "uncountable"; readonly label: string }
  | {
      readonly kind: "over-plan";
      readonly label: string;
      readonly counted: Billed;
      readonly planned: Billed;
    }
  | { readonly kind: "answer"; readonly label: string; readonly status: number }
  | { readonly kind: "unpublished"; readonly label: string; readonly why: string }
  | { readonly kind: "unfinished"; readonly label: string; readonly why: string }
  | { readonly kind: "no-answer"; readonly label: string; readonly errorClass: string }
  | { readonly kind: "over-cap"; readonly measuredUsd: string; readonly capUsd: string };

export type Sent = {
  readonly request: PlannedRequest;
  readonly outcome:
    | { readonly kind: "answer"; readonly status: number }
    | { readonly kind: "no-answer"; readonly errorClass: string }
    | { readonly kind: "app"; readonly published: boolean; readonly why: string }
    | { readonly kind: "job"; readonly finished: boolean; readonly why: string };
  readonly reading: Reading | null;
  readonly charged: Counts;
  readonly balanceMicros: number | null;
};

export type RunState = { readonly sent: ReadonlyArray<Sent>; readonly ending: Ending };

function queryText(request: PlannedRequest): string {
  if (request.role === "app-read") {
    return `paste ${request.path} into a local Instance whose only X reader is the X API`;
  }
  if (request.role === "compliance") {
    return `POST ${request.path} for a job of type tweets, PUT its ids to the upload address, poll the job until X ends it, GET its results from the download address`;
  }
  const pairs = Object.entries(request.query).map(([key, value]) => `${key}=${value}`);

  return `GET ${pairs.length === 0 ? request.path : `${request.path}?${pairs.join("&")}`}`;
}

function countsText(counts: Counts): string {
  return `${billedPostsOf(counts)} posts, ${counts.users} users, ${counts.usageReads} usage reads, ${counts.complianceJobs} compliance jobs = ${usd(costOf(counts))} USD`;
}

export function printPlan(config: Config): void {
  const { probe } = config.input;

  for (const [index, request] of config.plan.entries()) {
    const wait = request.settleFirst ? ` (waits ${BALANCE_SETTLE_MS / 1000} s first)` : "";

    process.stdout.write(
      `${probe} ${index + 1} ${request.label}${wait}\n  ${queryText(request)}\n  worst case: ${countsText(request.worst)}\n`,
    );
  }
  process.stdout.write(
    `${probe} worst case of the run: ${countsText(worstOf(config.plan))}; caps ${usd(config.caps.usdMicros)} USD and ${config.caps.posts} posts\n${probe} assumptions:\n${ASSUMPTIONS.map((line) => `  - ${line}\n`).join("")}`,
  );
  const usageRule = usageFailureRuleOf(probe, config.plan);

  if (usageRule !== undefined) process.stdout.write(`${probe} ${usageRule}\n`);
}

export function redacted(text: string, token: string): string {
  return [token, encodeURIComponent(token), JSON.stringify(token).slice(1, -1)]
    .reduce((kept, secret) => kept.replaceAll(secret, "[redacted]"), text)
    .replaceAll(/Bearer\s+[^\s"'\\]+/giu, "Bearer [redacted]");
}

function readingText(reading: Reading | null): ReadonlyArray<string> {
  if (reading === null) return ["counts=none"];
  if (reading.kind === "uncountable") return ["counts=uncountable"];
  const { counts, postIds, problems } = reading;

  return [
    `posts=${counts.posts} includedPosts=${counts.includedPosts} users=${counts.users} media=${counts.media} errors=${counts.errors}`,
    postIds.length > 0 ? `ids=${postIds.join(",")}` : "",
    problems.length > 0 ? `problems=${problems.join(",")}` : "",
  ];
}

function outcomeText(outcome: Sent["outcome"]): string {
  switch (outcome.kind) {
    case "answer":
      return `status=${outcome.status}`;
    case "no-answer":
      return `no-answer=${outcome.errorClass}`;
    case "app":
      return `published=${String(outcome.published)} ${outcome.why}`;
    case "job":
      return `finished=${String(outcome.finished)} ${outcome.why}`;
    default:
      return outcome satisfies never;
  }
}

export function printSent(probe: string, index: number, sent: Sent): void {
  const parts = [
    `${probe} ${index + 1} ${sent.request.label}`,
    outcomeText(sent.outcome),
    sent.balanceMicros === null ? "" : `balance=${usd(sent.balanceMicros)} USD`,
    ...readingText(sent.reading),
  ];

  process.stdout.write(`${parts.filter((part) => part !== "").join(" ")}\n`);
}

export function balanceAt(state: RunState, role: "opening-balance" | "closing-balance") {
  return state.sent.find((item) => item.request.role === role)?.balanceMicros ?? null;
}

function measuredSpendOf(state: RunState) {
  const balances = state.sent.flatMap((item) =>
    item.balanceMicros === null
      ? []
      : [{ label: item.request.label, totalBalanceUsd: usd(item.balanceMicros) }],
  );
  const opening = balanceAt(state, "opening-balance");
  const closing = balanceAt(state, "closing-balance");

  if (opening === null || closing === null) {
    return {
      known: false,
      reason: `measured spend unknown: the ${opening === null ? "opening" : "closing"} balance was not read`,
      balances,
    } as const;
  }
  return { known: true, spentUsd: usd(opening - closing), balances } as const;
}

function unansweredUsageOf(state: RunState): string | undefined {
  return state.sent
    .map((item) =>
      item.outcome.kind === "answer"
        ? usageQuestionOf(item.request, item.outcome.status)
        : undefined,
    )
    .find((question) => question !== undefined);
}

export function summaryOf(config: Config, folder: string, state: RunState) {
  const counted = state.sent.flatMap((item) =>
    item.reading?.kind === "counted" ? [item.reading.counts] : [],
  );
  const total = totalOf(counted);

  return {
    probe: config.input.probe,
    folder,
    ending: state.ending,
    usageQuestion: unansweredUsageOf(state),
    caps: capsRecord(config.caps),
    pricesUsd: {
      post: usd(PRICE_MICROS.post),
      user: usd(PRICE_MICROS.user),
      usageReadAssumed: usd(PRICE_MICROS.usageRead),
    },
    assumptions: ASSUMPTIONS,
    requests: state.sent.map((item) => ({
      label: item.request.label,
      outcome: item.outcome,
      counts: item.reading?.kind === "counted" ? item.reading.counts : null,
    })),
    totals: total,
    countedSpend: {
      complete: counted.length === state.sent.length,
      posts: billedPostsOf(total),
      complianceJobs: total.complianceJobs,
      atTablePricesUsd: usd(costOf({ ...total, usageReads: 0, complianceJobs: 0 })),
      withUsageReadsAssumedUsd: usd(costOf({ ...total, complianceJobs: 0 })),
      withJobsAssumedUsd: usd(costOf(total)),
    },
    chargedForCapsUsd: usd(costOf(totalOf(state.sent.map((item) => item.charged)))),
    measuredSpend: measuredSpendOf(state),
  };
}
