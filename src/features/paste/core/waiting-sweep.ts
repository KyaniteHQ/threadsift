import type { Ports } from "../../../core/kernel/ports.ts";
import { dueAgain, dueTries } from "../../../core/waiting-links/waiting-rows.ts";
import { budgetAnswered, waitingTokens } from "../../access/core/agent-token-budget.ts";
import { openedLinks } from "./open-link.ts";
import { saveExisting, storeUnopened } from "./save-link.ts";

const TRIED_AT_ONCE = 10;
const SWEEP_REQUESTS = 20;

export async function sweepWaitingLinks(ports: Ports, now: number): Promise<void> {
  const { db, config } = ports;
  const { links, trying } = await dueTries(db, waitingTokens(db, now), TRIED_AT_ONCE);

  if (links.length === 0) return;

  const openingOf = await openedLinks(
    ports,
    links.map(({ typedUrl }) => typedUrl),
    Math.min(SWEEP_REQUESTS, config.openingRequestLimit),
  );
  const tries = links.map(({ normalizedUrl, typedUrl: pasted, addedByToken }) => ({
    normalizedUrl,
    paste: { pasted, existing: "keep", addedByToken } as const,
    opening: openingOf(pasted),
  }));
  const untried = tries
    .filter(({ opening }) => opening.kind === "unsaved" && opening.state === "unopened")
    .map(({ normalizedUrl }) => normalizedUrl);

  await storeUnopened(
    ports,
    tries.flatMap(({ paste, opening }) =>
      opening.kind === "unsaved" && opening.state !== "unopened" ? [{ paste, opening }] : [],
    ),
    trying,
  );

  for (const { normalizedUrl, paste, opening } of tries) {
    if (opening.kind === "unsaved") continue;

    // oxlint-disable-next-line eslint/no-await-in-loop -- Each Item counts for the daily budget of its token before the next one.
    const saved = await budgetAnswered(db, paste.addedByToken, () =>
      saveExisting(ports, paste, opening, trying),
    );

    if (saved?.kind === "budget-spent" || saved?.kind === "unknown-token") {
      untried.push(normalizedUrl);
    }
  }

  if (untried.length > 0) await dueAgain(db, trying, untried);
}
