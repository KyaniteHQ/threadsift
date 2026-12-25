import type { SuppliedChange } from "../../../core/digest-state/supplied-digest.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { threadSupplied } from "../../item/core/supplied-publish.ts";
import type { SuppliedThread } from "../../item/core/supplied-publish.ts";
import type { StoredThread } from "../../source/core/stored-thread.ts";
import { requirementOf } from "./thread-requirements.ts";
import type { ThreadPolicy, Refusal, ThreadPlace } from "./thread-requirements.ts";

type Published = Extract<SuppliedThread, { kind: "published" }> | Refusal;

export async function publishThread(
  ports: Readonly<Pick<Ports, "db" | "files">>,
  place: Readonly<ThreadPlace>,
  thread: Readonly<StoredThread>,
  {
    supplied,
    policy,
  }: Readonly<{
    supplied: SuppliedChange;
    policy: ThreadPolicy;
  }>,
): Promise<Published> {
  const requirement = requirementOf(place, thread, policy);
  const published = await threadSupplied(ports, place, thread, {
    supplied,
    requires: requirement?.holds,
  });

  if (published.kind === "published") return published;

  if (requirement === undefined) throw new Error("A thread was refused without a requirement");

  return requirement.refusal;
}
