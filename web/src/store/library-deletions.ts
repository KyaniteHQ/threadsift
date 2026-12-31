import type { RefObject } from "react";

import type {
  GuardedDeleteRequest,
  RaisedRevision,
} from "../../../src/core/contract/guarded-delete-contract.ts";
import { signedOut } from "../base/calls.ts";
import { instanceNow } from "../base/instance-clock.ts";
import { showOtherVersion } from "../base/version-message.ts";
import type { LibraryDatabase } from "../data/database-context.ts";
import { deleteItem } from "./delete-api.ts";
import { closeDeletionMessage, tellDeletion } from "./deletion-messages.ts";
import type { DeleteAnswer, Refusal } from "./deletion.ts";
import { createDeletions } from "./deletions.ts";
import type { Deletions } from "./deletions.ts";
import type { LibraryItems } from "./library-items.ts";

function after(ms: number, run: () => void): () => void {
  const timer = window.setTimeout(run, ms);

  return () => {
    window.clearTimeout(timer);
  };
}

function refusedBy(recheck: () => void) {
  return (refusal: Refusal): void => {
    switch (refusal) {
      case "signed-out":
        signedOut();
        break;
      case "signed-in-again":
      case "library-changed":
        recheck();
        break;
      case "no-route":
        showOtherVersion();
        break;
      case "refused":
        break;
      default:
        refusal satisfies never;
    }
  };
}

const stepOf = (id: number, revision: number): string => `${String(id)}@${String(revision)}`;

function raisedRevisions() {
  const steps = new Map<string, number>();

  return {
    add: (raised: ReadonlyArray<RaisedRevision>): void => {
      for (const { id, from, to } of raised) steps.set(stepOf(id, from), to);
    },
    latest: (id: number, pressed: number): number => {
      let revision = pressed;

      for (
        let next = steps.get(stepOf(id, revision));
        next !== undefined && next > revision;
        next = steps.get(stepOf(id, revision))
      ) {
        revision = next;
      }

      return revision;
    },
  };
}

function sentAtRevision(
  database: string,
  items: Pick<LibraryItems, "keep">,
): (id: number, request: GuardedDeleteRequest) => Promise<DeleteAnswer> {
  const revisions = raisedRevisions();
  const running = new Set<Promise<DeleteAnswer>>();

  async function asked(id: number, request: GuardedDeleteRequest): Promise<DeleteAnswer> {
    const askedAt = performance.now();
    const answer = await deleteItem(database, id, request);

    if ("item" in answer) items.keep(answer.item, askedAt);
    if (answer.kind === "gone") revisions.add(answer.raised);

    return answer;
  }

  return async (id, request) => {
    const itemRevision = revisions.latest(id, request.itemRevision);
    const first = asked(id, { ...request, itemRevision });

    running.add(first);

    const answer = await first.finally(() => {
      running.delete(first);
    });

    if (answer.kind !== "changed") return answer;

    await Promise.allSettled(running);

    const raised = revisions.latest(id, itemRevision);

    return raised === itemRevision ? answer : asked(id, { ...request, itemRevision: raised });
  };
}

export function libraryDeletions(
  { name, recheck }: Pick<LibraryDatabase, "name" | "recheck">,
  signIn: Readonly<RefObject<string | null>>,
  items: Pick<LibraryItems, "keep" | "reload">,
): Deletions {
  const send = sentAtRevision(name, items);
  const deletions = createDeletions(
    {
      send,
      instanceNow,
      now: Date.now,
      after,
    },
    {
      signIn: () => signIn.current,
      gone: items.reload,
      kept: items.reload,
      refused: refusedBy(recheck),
      tell: (item, notice) => {
        tellDeletion(deletions, item, notice);
      },
      silence: closeDeletionMessage,
    },
  );

  return deletions;
}
