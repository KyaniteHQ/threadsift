import { REDDIT_WAIT } from "../../../core/contract/job-contract.ts";
import { parseLink } from "../../../core/contract/links.ts";
import type { RedditRef } from "../../../core/contract/links.ts";
import type { ClaimedIntakeJob } from "../../../core/jobs/job-outcome.ts";
import { isLastAttempt } from "../../../core/jobs/job-retry.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import type { Concluded, Fetched } from "../../source/core/details.ts";
import type { RedditThread } from "../../source/core/stored-thread.ts";
import { archivedThread } from "./archive-fill.ts";
import { fetchedOfOembed } from "./oembed-details.ts";
import { accountThread } from "./reddit-account-fetch.ts";
import { accountTurn } from "./reddit-account-turn.ts";

type RedditPorts = Pick<Ports, "db" | "secrets" | "network" | "pages" | "jobs" | "fetchers">;

function threadFilled(oembed: Readonly<Concluded>, thread: Readonly<RedditThread>): Concluded {
  const known = oembed.status === "ok" ? oembed.found : null;

  return {
    status: "ok",
    found: {
      title: known?.title ?? thread.title,
      author: known?.author ?? thread.author,
      community: known?.community ?? thread.community,
      content: { kind: "thread", thread },
    },
  };
}

export async function fetchedWithThread(
  ports: RedditPorts,
  source: Readonly<ClaimedIntakeJob>,
  ref: Readonly<RedditRef>,
  deadline: AbortSignal,
): Promise<Fetched> {
  const turn = await accountTurn(ports, source);

  if (turn.kind === "waiting") {
    return { status: "waiting", until: turn.until, limited: false, wait: REDDIT_WAIT };
  }

  const account =
    turn.kind === "held"
      ? await accountThread(ports, turn.held, ref, {
          lastAttempt: isLastAttempt(source.attempts),
          deadline,
        })
      : null;

  if (account?.kind === "waiting") {
    return {
      status: "waiting",
      until: account.until,
      limited: account.limited,
      wait: REDDIT_WAIT,
    };
  }

  const [fetched, served] = await Promise.all([
    fetchedOfOembed(ports.network, parseLink(source.address).normalizedUrl, deadline),
    account?.kind === "thread"
      ? account.thread
      : archivedThread(ports, source.itemId, ref, deadline),
  ]);

  return served === null ? fetched : threadFilled(fetched, served);
}
