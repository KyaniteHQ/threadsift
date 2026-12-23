import type { ReactNode } from "react";

import { HelpTip } from "./HelpTip.tsx";
import { useInSetting } from "./setting-context.ts";

export const SETTING_FORM = "flex max-w-(--settings-form) flex-col gap-s2";

export const SETTING_REVEAL = "flex max-w-(--settings-form) flex-col items-start gap-s3 *:m-0";

export const SETTING_ACTIONS = "flex flex-wrap items-center gap-x-s4 gap-y-s2";

export const SETTING_H3 =
  "m-0 font-display text-h3 leading-heading font-heading tracking-heading wrap-anywhere";

export const SETTING_NAME = "text-body font-control text-text";

export const SETTING_BOX =
  "min-h-target rounded-field border-(length:--field-edge) bg-transparent px-(--field-pad) has-aria-invalid:border-warn";

export const SETTING_ERROR = "fld-err static min-h-[1lh]";

export const SETTING_NOTE = "m-0 max-w-(--settings-form) text-meta text-muted";

export const SETTING_STATUS = "static block min-h-[1lh] text-meta text-muted";

export const SETTING_PROBLEM = "m-0 max-w-(--settings-form) text-meta text-warn";

export const SETTING_LINK =
  "inline-flex min-h-target items-center self-start text-body text-text underline underline-offset-[0.28em] hover:decoration-2";

export const CHOICES = "flex flex-wrap gap-x-s5 phone:gap-x-s4";

export const CHOICE =
  "relative inline-flex min-h-target min-w-target cursor-pointer items-center justify-center text-body text-muted underline-offset-[0.42em] decoration-(length:--current-w) hover:text-text has-checked:text-text has-checked:underline has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-acc-ink";

export const ASK = "m-0 flex min-w-0 flex-col items-stretch gap-s2 border-0 p-0";

export function useChoiceClass(): string {
  return useInSetting() ? CHOICE : "st-b";
}

export function Choices({
  labelledBy,
  describedBy,
  children,
}: Readonly<{ labelledBy: string; describedBy?: string | undefined; children: ReactNode }>) {
  return (
    <div
      role="radiogroup"
      className={CHOICES}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
    >
      {children}
    </div>
  );
}

export interface Named {
  readonly name: string;
  readonly help?: string | undefined;
  readonly helpId?: string | undefined;
}

export function NamedPart({
  name,
  help,
  helpId,
  children,
}: Readonly<Named & { children: ReactNode }>) {
  return (
    <div className="flex min-h-ctl-h items-center">
      {children}
      {help === undefined ? null : <HelpTip id={helpId} name={name} text={help} />}
    </div>
  );
}

export function KeyProblem({ id, text }: Readonly<{ id: string; text: string | null }>) {
  return text === null ? null : (
    <p id={id} className={`${SETTING_PROBLEM} mb-s2`}>
      {text}
    </p>
  );
}

interface Fact {
  readonly name: string;
  readonly value: string;
}

export function SettingFacts({ facts }: Readonly<{ facts: ReadonlyArray<Fact> }>) {
  return (
    <dl className="m-0 flex max-w-(--settings-form) flex-col gap-s2 text-body">
      {facts.map(({ name, value }) => (
        <div key={name} className="flex flex-wrap justify-between gap-x-s4">
          <dt>{name}</dt>
          <dd className="m-0 text-muted wrap-anywhere">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function SettingGuide({ to, children }: Readonly<{ to: string; children: string }>) {
  return (
    <a className={SETTING_LINK} href={to} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

export const BACKUP_PART = "flex min-w-0 flex-col items-start gap-s3";

export function SettingHeading({ name, help }: Readonly<{ name: string; help?: string }>) {
  return (
    <NamedPart name={name} help={help}>
      <h3 className={SETTING_H3}>{name}</h3>
    </NamedPart>
  );
}

export function SettingRow({
  id,
  children,
  ...named
}: Readonly<Named & { id: string; children: ReactNode }>) {
  return (
    <div className="flex min-h-target flex-wrap items-center justify-between gap-x-s4">
      <NamedPart {...named}>
        <span id={id} className="text-body">
          {named.name}
        </span>
      </NamedPart>
      {children}
    </div>
  );
}
