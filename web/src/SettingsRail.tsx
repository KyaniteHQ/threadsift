import { type MouseEvent, useCallback, useId, useRef } from "react";

import { SETTINGS } from "./access-text.ts";
import { Icon } from "./Icon.tsx";
import { SETTINGS_LINKS } from "./SettingsSections.tsx";
import { useJumpMenu } from "./use-jump-menu.ts";
import { useSectionInView } from "./use-section-in-view.ts";

const SECTION_IDS = SETTINGS_LINKS.map(({ id }) => id);

function focusHeading(event: MouseEvent<HTMLAnchorElement>): void {
  const heading = document.querySelector(`${event.currentTarget.hash} h2`);

  requestAnimationFrame(() => {
    if (heading instanceof HTMLElement) heading.focus({ preventScroll: true });
  });
}

export function SettingsRail({ ready }: Readonly<{ ready: boolean }>) {
  const nav = useRef<HTMLElement>(null);
  const listId = useId();
  const current = useSectionInView(nav, SECTION_IDS, ready);
  const { button, open, toggle, close } = useJumpMenu(nav);

  const follow = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      close();
      focusHeading(event);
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
