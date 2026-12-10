import { useCallback, useEffect, useId, useRef } from "react";
import type { RefObject } from "react";

import { elementById } from "./element-by-id.ts";
import { focusHeir } from "./focus-heir.ts";
import { scrollInto } from "./jump-to-comments.ts";
import { postHeadingElements } from "./post-headings.ts";
import type { ContentsEntry, SectionIds } from "./reader-sections.ts";
import { SHORTCUTS } from "./reader-shortcuts.ts";
import { CONTENTS_TITLE } from "./reader-text.ts";
import { READER_SECTIONS, useSectionInView } from "./use-section-in-view.ts";
import type { Located } from "./use-section-in-view.ts";

const CURRENT = "[aria-current]";

function keyOf(entry: ContentsEntry, ids: SectionIds): string {
  return entry.kind === "heading" ? `${ids.post}#${String(entry.index)}` : ids[entry.section];
}

function elementsOf(
  entries: ReadonlyArray<ContentsEntry>,
  ids: SectionIds,
): ReadonlyArray<HTMLElement | null> {
  const headings = postHeadingElements(elementById(ids.post));

  return entries.map((entry) =>
    entry.kind === "heading" ? (headings[entry.index] ?? null) : elementById(ids[entry.section]),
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
  shortcut,
}: Readonly<{ entry: ContentsEntry; ids: SectionIds; current: boolean; shortcut: boolean }>) {
  const go = useCallback((): void => {
    const [section] = elementsOf([entry], ids);
    const heading = entry.kind === "heading" ? section : section?.querySelector("h3");

    if (section === null || section === undefined) return;

    heading?.focus({ preventScroll: true });
    scrollInto(section, "start");
  }, [entry, ids]);

  return (
    <button
      ref={focusHeir}
      type="button"
      className="nav-link"
      aria-current={current ? "location" : undefined}
      aria-keyshortcuts={shortcut ? SHORTCUTS.contents : undefined}
      onClick={go}
    >
      {entry.title}
      {entry.kind === "section" && entry.count !== null ? (
        <span className="rd-contents-n">{entry.count}</span>
      ) : null}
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
  const current = useSectionInView(nav, locate, true, READER_SECTIONS);

  useKeptInView(list, current);

  const [first] = entries;
  const shortcut = current ?? (first === undefined ? null : keyOf(first, ids));

  return (
    <nav ref={nav} className="rd-contents" aria-labelledby={heading}>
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
              <Entry
                entry={entry}
                ids={ids}
                current={key === current}
                shortcut={key === shortcut}
              />
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
