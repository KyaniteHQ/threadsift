import { and, eq } from "drizzle-orm";

import type { Acceptance } from "../../../core/contract/proposal-contract.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import {
  LIBRARY_CHANGED,
  isLibraryChanged,
  libraryChanged,
  libraryRead,
  readShows,
  showingLibrary,
} from "../../../core/library-hold/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import { proposalExists, proposals } from "../../../core/schema/schema.ts";
import { PROPOSAL } from "./proposal-kinds.ts";
import { rejection } from "./proposal-lifecycle.ts";
import { readProposalState } from "./proposal-page.ts";

const DECIDED: ReadonlySet<Acceptance> = new Set(["done", "applying"]);

async function decided(ports: JobPorts, id: number, shown: ShownLibrary): Promise<Acceptance> {
  const [found] = await ports.db
    .select({ kind: proposals.kind, state: proposals.state })
    .from(proposals)
    .where(eq(proposals.id, id));

  if (found === undefined) return "unknown";

  if (found.state === "accepted") return "not-open";

  const outcome = await PROPOSAL[found.kind].accept(ports, id, shown);

  if (outcome !== "unknown") return outcome;

  return (await readProposalState(ports.db, id)) === undefined ? "unknown" : "not-open";
}

export async function acceptProposal(
  ports: JobPorts,
  id: number,
  shown: ShownLibrary,
): Promise<Acceptance | LibraryChanged> {
  if (await libraryChanged(ports.db, shown)) return LIBRARY_CHANGED;

  const outcome = await decided(ports, id, shown);

  return DECIDED.has(outcome) || !(await libraryChanged(ports.db, shown))
    ? outcome
    : LIBRARY_CHANGED;
}

type Rejection = "rejected" | "unknown" | "not-open" | LibraryChanged;

export async function rejectProposal(
  db: Database,
  id: number,
  shown: ShownLibrary,
): Promise<Rejection> {
  const results = await showingLibrary(db, shown, [rejection(db, id)]);

  if (isLibraryChanged(results)) return results;

  const [moved] = results;

  if (Array.isArray(moved) && moved.length > 0) return "rejected";

  const [identity, [found]] = await db.batch([
    libraryRead(db),
    db
      .select({ id: proposals.id })
      .from(proposals)
      .where(and(eq(proposals.id, id), proposalExists())),
  ] as const);

  if (!readShows(shown, identity)) return LIBRARY_CHANGED;

  return found === undefined ? "unknown" : "not-open";
}
