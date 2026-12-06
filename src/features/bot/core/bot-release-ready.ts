import { BOT_RELEASE_REPOSITORY } from "../../../core/contract/bot-install-contract.ts";
import { hex } from "../../../core/contract/encoding.ts";
import { HOP_DEADLINE_MS } from "../../../core/contract/request-waits.ts";
import { guardedFetchBytes } from "../../../core/kernel/fetch-guard.ts";
import type { JobPorts } from "../../../core/kernel/job-outcome.ts";
import { grokBotConnection } from "../../ai/core/grok-bot-ready.ts";
import { EXPECTED_BOT_RELEASE } from "./expected-bot-release.ts";

const MANIFEST_MAX_BYTES = 4096;

async function releasePublished({ network, crypto, config }: Readonly<JobPorts>): Promise<boolean> {
  const { tag, manifestSha256 } = EXPECTED_BOT_RELEASE;
  const address = `${config.botReleaseOrigin}/${BOT_RELEASE_REPOSITORY}/${tag}/bot/RELEASE.sha256`;

  const outcome = await guardedFetchBytes(
    network,
    address,
    { stopAt: () => true, dataMaxBytes: MANIFEST_MAX_BYTES },
    AbortSignal.timeout(HOP_DEADLINE_MS),
  );

  return (
    outcome.kind === "bytes" &&
    !outcome.cut &&
    hex(crypto.sha256(new TextDecoder().decode(outcome.bytes))) === manifestSha256
  );
}

export async function botReachesRelease(ports: Readonly<JobPorts>): Promise<boolean> {
  return (await grokBotConnection(ports)).kind === "ready" && (await releasePublished(ports));
}
