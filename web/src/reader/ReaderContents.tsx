import { useCallback, useEffect, useId, useRef } from "react";
import type { RefObject } from "react";

import { focusHeir } from "./focus-heir.ts";
import { scrollInto } from "./jump-to-comments.ts";
import { useArrival } from "./place-arrival.ts";
import { postHeadingElements } from "./post-headings.ts";
import { needsColumn } from "./reader-sections.ts";
import type { ContentsEntry, SectionIds } from "./reader-sections.ts";
import { CONTENTS_TITLE } from "./reader-text.ts";
import { useSectionInView } from "./use-section-in-view.ts";
import type { Located } from "./use-section-in-view.ts";

const CURRENT = "[aria-current]";

function keyOf(entry: ContentsEntry, ids: SectionIds): string {
  return entry.kind === "heading" ? `${ids.post}#${String(entry.index)}` : ids[entry.section];
}

function elementsOf(
  entries: ReadonlyArray<ContentsEntry>,
  ids: SectionIds,
): ReadonlyArray<HTMLElement | null> {
  const headings = postHeadingElements(document.getElementById(ids.post));

  return entries.map((entry) =>
    entry.kind === "heading"
      ? (headings[entry.index] ?? null)
      : document.getElementById(ids[entry.section]),
  );
}

function locateEntries(
  entries: ReadonlyArray<ContentsEntry>,
  ids: SectionIds,
): ReadonlyArray<Located> {
  const elements = elementsOf(entries, ids);

  return entries.flatMap((entry, at) => {
    const element = elements[at];

    return element === null || element === undefined ? [] : [[keyOf(entry, ids), element] as const];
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
  ids,
  current,
}: Readonly<{ entry: ContentsEntry; ids: SectionIds; current: boolean }>) {
  const { end } = useArrival();

  const go = useCallback((): void => {
    const [section] = elementsOf([entry], ids);
    const heading = entry.kind === "heading" ? section : section?.querySelector("h3");

    if (section === null || section === undefined) return;

    end();
    heading?.focus({ preventScroll: true });
    scrollInto(section, "start");
  }, [end, entry, ids]);

  return (
    <button
      ref={focusHeir}
      type="button"
      className="rd-toc-link"
      aria-current={current ? "location" : undefined}
      onClick={go}
    >
      {entry.title}
    </button>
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
  ids,
}: Readonly<{ entries: ReadonlyArray<ContentsEntry>; ids: SectionIds }>) {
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
      <h3 id={heading} className="rd-h">
        {CONTENTS_TITLE}
      </h3>
      <ul ref={list} role="list">
        {entries.map((entry) => {
          const key = keyOf(entry, ids);

          return (
            <li
              key={key}
              dir={entry.kind === "heading" ? "auto" : undefined}
              data-depth={entry.kind === "heading" ? entry.depth : undefined}
            >
              <Entry entry={entry} ids={ids} current={key === current} />
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
