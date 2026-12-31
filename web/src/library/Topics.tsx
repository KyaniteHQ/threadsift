import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

import type { FilterCounts } from "../../../src/core/contract/filter-counts-contract.ts";
import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { LIBRARY_PATH, libraryPath } from "../base/address.ts";
import { MORE_LABEL, TOPICS } from "../base/text.ts";
import { Dot } from "../frame/Dot.tsx";
import { Menu, MenuLink } from "../frame/Menu.tsx";
import { InternalLink } from "../kit/InternalLink.tsx";

type Topic = Readonly<Pick<FilterCounts["topics"][number], "key" | "name" | "color">>;

const LINK_CLASS =
  "-mx-3 inline-flex min-h-11 min-w-11 items-center px-3 text-meta whitespace-nowrap no-underline underline-offset-4 hover:underline aria-[current]:font-ctl";

const CHOSEN_CLASS =
  "-mx-1.5 bg-(image:--stroke) bg-size-[100%_1.75em] bg-center bg-no-repeat px-1.5 text-(--mark-text) underline decoration-(--mark-line) decoration-2 underline-offset-8";

function useFit(topics: ReadonlyArray<Topic>) {
  const line = useRef<HTMLUListElement>(null);
  const [hidden, setHidden] = useState<ReadonlyArray<string>>([]);

  useLayoutEffect(() => {
    const list = line.current;

    if (list === null) return NOTHING;

    const fit = (): void => {
      const away = topics.flatMap(({ key }, at) => {
        const entry = list.children[at + 1];

        return entry instanceof HTMLElement && entry.offsetTop > 0 ? [key] : [];
      });

      setHidden((was) => (was.join() === away.join() ? was : away));
    };

    const watcher = new ResizeObserver(fit);

    for (const watched of [list, ...list.children]) watcher.observe(watched);

    return () => {
      watcher.disconnect();
    };
  }, [topics]);

  return { line, hidden };
}

function TopicLine({
  to,
  color,
  chosen,
  children,
}: Readonly<{ to: string; color: number | "none"; chosen: boolean; children: ReactNode }>) {
  return (
    <InternalLink
      to={to}
      topic={color}
      className={LINK_CLASS}
      aria-current={chosen ? "true" : undefined}
    >
      {chosen || color === "none" ? null : <Dot className="me-(--dot-gap)" />}
      <bdi className={chosen ? CHOSEN_CLASS : undefined}>{children}</bdi>
    </InternalLink>
  );
}

export const Topics = memo(function Topics({
  topics,
  current,
  searching,
}: Readonly<{ topics: ReadonlyArray<Topic>; current: string | null; searching: boolean }>) {
  const chosen = searching ? null : current;
  const { line, hidden } = useFit(topics);
  const away = topics.find(({ key }) => key === chosen && hidden.includes(key));

  const label = useMemo(
    () =>
      away === undefined ? (
        MORE_LABEL
      ) : (
        <bdi className={CHOSEN_CLASS} data-topic={away.color}>
          {away.name}
        </bdi>
      ),
    [away],
  );

  return (
    <nav aria-label={TOPICS.label} className="mt-1 flex h-11 items-start gap-6 md:mt-0">
      <ul
        ref={line}
        role="list"
        className="relative flex h-11 min-w-0 flex-1 flex-wrap gap-x-6 overflow-clip [overflow-clip-margin:0.75rem]"
      >
        <li>
          <TopicLine to={LIBRARY_PATH} color="none" chosen={chosen === null}>
            {TOPICS.all}
          </TopicLine>
        </li>
        {topics.map(({ key, name, color }) => (
          <li key={key} className={hidden.includes(key) ? "invisible" : undefined}>
            <TopicLine to={libraryPath({ topic: key })} color={color} chosen={key === chosen}>
              {name}
            </TopicLine>
          </li>
        ))}
      </ul>
      {hidden.length === 0 ? null : (
        <Menu label={label}>
          {topics.map(({ key, name, color }) => (
            <MenuLink
              key={key}
              to={libraryPath({ topic: key })}
              topic={color}
              current={key === chosen ? "true" : undefined}
            >
              <Dot />
              <bdi className="min-w-0 wrap-anywhere">{name}</bdi>
            </MenuLink>
          ))}
        </Menu>
      )}
    </nav>
  );
});
