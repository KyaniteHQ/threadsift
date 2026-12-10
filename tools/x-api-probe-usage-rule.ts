import { endsRunOn } from "./x-api-probe-plan.ts";
import type { PlannedRequest, ProbeName } from "./x-api-probe-plan.ts";

const USAGE_UNANSWERED =
  "does not show whether a usage read costs anything, and its balance-lag check rests on the lookups alone";

export function usageFailureRuleOf(
  probe: ProbeName,
  plan: ReadonlyArray<PlannedRequest>,
): string | undefined {
  const labels = plan.flatMap((request) => (request.role === "usage" ? [request.label] : []));

  return labels.length === 0
    ? undefined
    : `An answer to ${labels.join(", ")} with a status below 600 other than 200, 401 and 429 is saved, stays charged at its worst case, and the run goes on; such a run of ${probe} ${USAGE_UNANSWERED}.`;
}

export function usageQuestionOf(request: PlannedRequest, status: number): string | undefined {
  return request.role === "usage" && status !== 200 && !endsRunOn(request, status)
    ? `unanswered: the usage read failed with ${status}, so this run ${USAGE_UNANSWERED}`
    : undefined;
}
