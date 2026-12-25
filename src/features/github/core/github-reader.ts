import { GITHUB_WAIT } from "../../../core/contract/job-contract.ts";
import { parseLink } from "../../../core/contract/links.ts";
import type { ClaimingReader } from "../../source/core/source-reader.ts";
import { githubClosing } from "./github-cooldown.ts";
import { fetchedOfRepository } from "./github-fetch.ts";

export const githubReader: ClaimingReader = {
  takes: (address) => parseLink(address).kind === "github-repo",
  details: (ports, address, attempts, deadline) =>
    fetchedOfRepository(ports, attempts, parseLink(address).normalizedUrl, deadline),
  closing: (db, job, how) =>
    how.kind === "deferred" && how.wait === GITHUB_WAIT ? [githubClosing(db, job)] : [],
};
