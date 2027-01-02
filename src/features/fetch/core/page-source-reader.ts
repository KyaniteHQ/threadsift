import { isRedditOrXLink, parseLink } from "../../../core/contract/links.ts";
import type { SuppliedPage } from "../../../core/contract/supplied-page.ts";
import { guardedFetch } from "../../../core/kernel/fetch-guard.ts";
import { SMALL_POLICY } from "../../../core/kernel/fetch-policies.ts";
import type { PageReader } from "../../../core/kernel/page-reader.ts";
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

export const pageSourceReader: SourceReader = {
  details: async ({ network, pages }, address, _attempts, deadline) => {
    if (isRedditOrXLink(address)) return NOT_REQUESTED;

    return fetchedOf(
      await guardedFetch(
        network,
        address,
        { ...SMALL_POLICY, htmlMaxBytes: pages.maxHtmlBytes },
        deadline,
      ),
      async (page) => {
        const code = await codeOfGithubFile(network, page.url, deadline);

        if (code.kind === "code") return detailsOfCode(pages, page, code.text, deadline);

        const details = await detailsOfPage(pages, page, parseLink(address), deadline);

        return code.kind === "failed" ? withoutCode(details, code.doubt) : details;
      },
      "redirect-stopped",
    );
  },
};
