import { useCallback, useId, useRef } from "react";
import type { MouseEvent } from "react";

import { SETTINGS } from "./access-text.ts";
import { elementById } from "./element-by-id.ts";
import { Icon } from "./Icon.tsx";
import { hasModifier } from "./routing.ts";
import { SETTINGS_LINKS } from "./SettingsSections.tsx";
import { useJumpMenu } from "./use-jump-menu.ts";
import { PAGE_SECTIONS, locateIds, useSectionInView } from "./use-section-in-view.ts";

const SECTION_IDS = SETTINGS_LINKS.map(({ id }) => id);

const locateSections = () => locateIds(SECTION_IDS);

function focusHeading(id: string): void {
  requestAnimationFrame(() => {
    elementById(`${id}-title`)?.focus({ preventScroll: true });
  });
}

export function SettingsRail({ ready }: Readonly<{ ready: boolean }>) {
  const nav = useRef<HTMLElement>(null);
  const listId = useId();
  const current = useSectionInView(nav, locateSections, ready, PAGE_SECTIONS);
  const { button, open, toggle, close } = useJumpMenu(nav);

  const follow = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.button !== 0 || hasModifier(event)) return;

      close();
      focusHeading(event.currentTarget.hash.slice(1));
    },
    [close],
  );

  return (
    <nav ref={nav} className="st-rail" aria-label={SETTINGS.sectionsLabel} data-open={open}>
      <button
        ref={button}
        type="button"
        className="st-jump"
        aria-expanded={open}
        aria-controls={listId}
        onClick={toggle}
      >
        <span>{SETTINGS.jumpLabel}</span>
        <Icon name="chevron" className="ic ic-s st-jump-ic" />
      </button>
      <ul id={listId} role="list" className="st-rail-list">
        {SETTINGS_LINKS.map(({ id, title }) => (
          <li key={id}>
            <a
              className="st-rail-link"
              href={`#${id}`}
              aria-current={id === current ? "location" : undefined}
              onClick={follow}
            >
              {title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
