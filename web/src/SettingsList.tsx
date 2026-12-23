import { useId } from "react";

import { settingPath } from "./address.ts";
import type { SettingId } from "./address.ts";
import { InternalLink } from "./InternalLink.tsx";
import type { Exception } from "./setting-exceptions.ts";
import { entryId } from "./setting-ids.ts";
import { SettingIcon } from "./SettingIcon.tsx";
import { SETTING_GROUPS, SETTING_TITLES, SETTINGS_PAGE } from "./settings-text.ts";

export type Exceptions = Readonly<Partial<Record<SettingId, Exception | null>>>;

interface Listed {
  readonly shownId: SettingId | null;
  readonly exceptions: Exceptions;
}

function Entry({ id, shownId, exceptions }: Readonly<Listed & { id: SettingId }>) {
  const current = id === shownId;
  const exception = exceptions[id] ?? null;

  return (
    <li>
      <InternalLink
        id={entryId(id)}
        className="flex min-h-target items-center gap-s3 text-meta text-inherit no-underline"
        to={settingPath(id)}
        aria-current={current ? "page" : undefined}
      >
        <SettingIcon id={id} />
        <span className="st-name font-control" data-topic={current ? "3" : undefined}>
          {SETTING_TITLES[id]}
        </span>
        {exception === null ? null : (
          <span className="ms-auto text-end font-control text-warn">{exception}</span>
        )}
      </InternalLink>
    </li>
  );
}

const LIST = "m-0 list-none p-0";

function Group({
  name,
  ids,
  ...listed
}: Readonly<Listed & { name: string; ids: ReadonlyArray<SettingId> }>) {
  const nameId = useId();

  return (
    <>
      <p id={nameId} className="mt-s3 mb-0 text-meta text-muted">
        {name}
      </p>
      <ul role="list" className={LIST} aria-labelledby={nameId}>
        {ids.map((id) => (
          <Entry key={id} id={id} {...listed} />
        ))}
      </ul>
    </>
  );
}

export function SettingsList({ hidden, ...listed }: Readonly<Listed & { hidden: boolean }>) {
  return (
    <nav className="st-list" aria-label={SETTINGS_PAGE.title} hidden={hidden}>
      <ul role="list" className={LIST}>
        <Entry id="look" {...listed} />
      </ul>
      {SETTING_GROUPS.map((group) => (
        <Group key={group.name} {...group} {...listed} />
      ))}
    </nav>
  );
}
