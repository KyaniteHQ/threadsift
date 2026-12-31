import type { RefObject } from "react";

import type { RaisedRevision } from "../../../src/core/contract/guarded-delete-contract.ts";
import { signedOut } from "../base/calls.ts";
import { instanceNow } from "../base/instance-clock.ts";
import { serialQueue } from "../base/serial-queue.ts";
import { showOtherVersion } from "../base/version-message.ts";
import type { LibraryDatabase } from "../data/database-context.ts";
import { deleteItem } from "./delete-api.ts";
import { closeDeletionMessage, tellDeletion } from "./deletion-messages.ts";
import type { Refusal } from "./deletion.ts";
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

export function libraryDeletions(
  { name, recheck }: Pick<LibraryDatabase, "name" | "recheck">,
  signIn: Readonly<RefObject<string | null>>,
  items: Pick<LibraryItems, "keep" | "reload">,
): Deletions {
  const oneByOne = serialQueue();
  const revisions = raisedRevisions();
  const deletions = createDeletions(
    {
      send: (id, request) =>
        oneByOne(async () => {
          const askedAt = performance.now();
          const itemRevision = revisions.latest(id, request.itemRevision);
          const answer = await deleteItem(name, id, { ...request, itemRevision });

          if ("item" in answer) items.keep(answer.item, askedAt);
          if (answer.kind === "gone") revisions.add(answer.raised);

          return answer;
        }),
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
