import { useEffect, useState } from "react";
import type { RefObject } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { useRoute } from "../base/navigate-context.ts";
import { whenOnPage } from "../base/when-on-page.ts";
import { PANEL_SELECTOR } from "./panel-dom.ts";

export function useArrivalFocus(
  heading: RefObject<HTMLHeadingElement | null>,
  ready: boolean,
): void {
  const { address, opener } = useRoute();
  const [link] = useState(() => (opener?.page === address ? opener.link : null));

  useEffect(() => {
    const element = heading.current;
    const page = element?.closest(".pg") ?? null;

    if (!ready || element === null || page === null) return NOTHING;

    if (document.querySelector(PANEL_SELECTOR) === null) element.focus();

    if (link === null) return NOTHING;

    return whenOnPage(
      page,
      () => page.querySelector<HTMLElement>(`a[href="${CSS.escape(link)}"]`),
      (opened) => {
        if (document.activeElement === element) opened.focus();
      },
    );
  }, [heading, link, ready]);
}
