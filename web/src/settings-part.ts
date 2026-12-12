import type { ReactNode } from "react";

import type { SettingsLoad } from "./settings-load-types.ts";

export interface SectionLink {
  readonly id: string;
  readonly title: string;
  readonly read?: keyof SettingsLoad;
}

export interface SettingsPart {
  readonly links: ReadonlyArray<SectionLink>;
  readonly draw: (loaded: SettingsLoad) => ReactNode;
}

export interface SectionEntry<State> {
  readonly link: SectionLink;
  readonly draw: (state: State) => ReactNode;
}

export const linksOf = <State>(entries: ReadonlyArray<SectionEntry<State>>): Array<SectionLink> =>
  entries.map(({ link }) => link);
