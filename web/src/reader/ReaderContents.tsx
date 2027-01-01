import { useCallback, useEffect, useId, useRef } from "react";
import type { RefObject } from "react";

import { languageOf } from "../base/language.ts";
import { useInternalLink } from "../base/routing.ts";
import { focusHeir } from "./focus-heir.ts";
import { scrollInto } from "./jump-to-comments.ts";
import { useArrival } from "./place-arrival.ts";
import { needsColumn } from "./reader-sections.ts";
import type { ContentsEntry, SectionIds } from "./reader-sections.ts";
import { CONTENTS_TITLE } from "./reader-text.ts";
import { useSectionInView } from "./use-section-in-view.ts";
import type { Located } from "./use-section-in-view.ts";

const CURRENT = "[aria-current]";

const SECTION_HEADING = ".rd-h";

function idOf(entry: ContentsEntry, ids: SectionIds): string {
  return entry.kind === "heading" ? entry.id : ids[entry.section];
}

function locateEntries(
  entries: ReadonlyArray<ContentsEntry>,
  ids: SectionIds,
): ReadonlyArray<Located> {
  return entries.flatMap((entry) => {
    const id = idOf(entry, ids);
    const element = document.getElementById(id);

    return element === null ? [] : [[id, element] as const];
  });
}

function keepInView(list: HTMLElement, entry: HTMLElement): void {
  const top = entry.offsetTop;
  const bottom = top + entry.offsetHeight;

  if (top < list.scrollTop) list.scrollTop = top;
  else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
}

function Entry({
  entry,
  id,
  current,
}: Readonly<{ entry: ContentsEntry; id: string; current: boolean }>) {
  const { end } = useArrival();

  const go = useInternalLink(
    useCallback((): void => {
      const target = document.getElementById(id);

      if (target === null) return;

      end();
      (target.querySelector<HTMLElement>(SECTION_HEADING) ?? target).focus({ preventScroll: true });
      scrollInto(target, "start");
    }, [end, id]),
  );

  return (
    <a
      ref={focusHeir}
      href={`#${id}`}
      className="rd-toc-link"
      aria-current={current ? "location" : undefined}
      onClick={go}
    >
      {entry.title}
    </a>
  );
}

function useKeptInView(list: RefObject<HTMLUListElement | null>, current: string | null): void {
  useEffect(() => {
    const entry = current === null ? null : list.current?.querySelector<HTMLElement>(CURRENT);

    if (list.current !== null && entry !== null && entry !== undefined) {
      keepInView(list.current, entry);
    }
  }, [list, current]);
}

export function Contents({
  entries,
  language,
  ids,
}: Readonly<{
  entries: ReadonlyArray<ContentsEntry>;
  language: string | null;
  ids: SectionIds;
}>) {
  const nav = useRef<HTMLElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const heading = useId();
  const locate = useCallback(() => locateEntries(entries, ids), [entries, ids]);
  const current = useSectionInView(nav, locate);

  useKeptInView(list, current);

  return (
    <nav
      ref={nav}
      className="rd-contents"
      data-column={needsColumn(entries) || undefined}
      aria-labelledby={heading}
    >
      <h2 id={heading} className="rd-h">
        {CONTENTS_TITLE}
      </h2>
      <ul ref={list} role="list">
        {entries.map((entry) => {
          const id = idOf(entry, ids);

          return (
            <li
              key={id}
              dir={entry.kind === "heading" ? "auto" : undefined}
              lang={entry.kind === "heading" ? languageOf(language) : undefined}
              data-depth={entry.kind === "heading" ? entry.depth : undefined}
            >
              <Entry entry={entry} id={id} current={id === current} />
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
