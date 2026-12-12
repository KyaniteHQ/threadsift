import { useCallback } from "react";
import type { ReactNode } from "react";

import { Alert } from "./Alert.tsx";
import type { Loaded, SettingsLoad, SettingsViews } from "./settings-load-types.ts";
import type { SectionEntry } from "./settings-part.ts";
import { SettingsSection } from "./SettingsSection.tsx";
import { useSaved } from "./use-settings-load.ts";

export interface SectionSpec<View> {
  readonly id: string;
  readonly title: string;
  readonly intro: string;
  readonly loadFailed: string;
  readonly lead?: ReactNode;
  readonly foot?: ReactNode;
  readonly Form: (props: Readonly<{ view: View; changed: (view: View) => void }>) => ReactNode;
}

export function LoadedSection<View>({
  id,
  title,
  intro,
  loadFailed,
  lead,
  foot,
  initial,
  after,
  Form,
}: Readonly<
  SectionSpec<View> & { initial: Loaded<View> | undefined; after?: (view: View) => void }
>) {
  const { saved, ready } = useSaved<View>();
  const loaded = saved ?? initial;

  const changed = useCallback(
    (view: View) => {
      ready(view);
      after?.(view);
    },
    [ready, after],
  );

  return (
    <SettingsSection id={id} title={title} intro={intro} pending={loaded === undefined}>
      {lead}
      {loaded?.kind === "ready" ? (
        <Form view={loaded.view} changed={changed} />
      ) : (
        <Alert text={loadFailed} />
      )}
      {foot}
    </SettingsSection>
  );
}

export function sectionFor<
  Key extends keyof SettingsViews,
  State extends { readonly loaded: SettingsLoad },
>(
  read: Key,
  section: SectionSpec<SettingsViews[Key]>,
  after?: (state: State) => (view: SettingsViews[Key]) => void,
): SectionEntry<State> {
  return {
    link: { ...section, read },
    draw: (state) => (
      <LoadedSection
        {...section}
        initial={state.loaded[read]}
        {...(after && { after: after(state) })}
      />
    ),
  };
}
