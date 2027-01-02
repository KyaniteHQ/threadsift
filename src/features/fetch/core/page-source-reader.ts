import { isRedditOrXLink, parseLink } from "../../../core/contract/links.ts";
import type { SuppliedPage } from "../../../core/contract/supplied-page.ts";
import { guardedFetch } from "../../../core/kernel/fetch-guard.ts";
import { SMALL_POLICY } from "../../../core/kernel/fetch-policies.ts";
import type { PageReader } from "../../../core/kernel/page-reader.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { filesOfGist, isGist } from "../../github/core/gist-files.ts";
import { codeOfGithubFile } from "../../github/core/github-file.ts";
import {
  NOT_REQUESTED,
  detailsOfCode,
  detailsOfPage,
  detailsOfSuppliedPage,
  fetchedOf,
  readOrTimeOut,
  withoutCode,
} from "../../source/core/details.ts";
import type { Concluded } from "../../source/core/details.ts";
import type { SourceReader } from "../../source/core/source-reader.ts";

export function suppliedDetails(
  pages: Readonly<PageReader>,
  page: SuppliedPage,
  address: string,
  deadline: AbortSignal,
): Promise<Concluded> {
  return readOrTimeOut(() => detailsOfSuppliedPage(pages, page, address, deadline));
}

export async function pageDetails(
  { network, pages }: Readonly<Pick<Ports, "network" | "pages">>,
  address: string,
  deadline: AbortSignal,
): Promise<Concluded> {
  if (isRedditOrXLink(address)) return NOT_REQUESTED;

  return fetchedOf(
    await guardedFetch(
      network,
      address,
      { ...SMALL_POLICY, htmlMaxBytes: pages.maxHtmlBytes },
      deadline,
    ),
    async (page) => {
      const code = isGist(page.url)
        ? await filesOfGist(network, page, deadline)
        : await codeOfGithubFile(network, page.url, deadline);

      if (code.kind === "code") return detailsOfCode(pages, page, code, deadline);

      return withoutCode(await detailsOfPage(pages, page, parseLink(address), deadline), code);
    },
    "redirect-stopped",
  );
}

export const pageSourceReader: SourceReader = {
  details: (ports, address, _attempts, deadline) => pageDetails(ports, address, deadline),
};
