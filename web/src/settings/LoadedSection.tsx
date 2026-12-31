import type { ReactNode } from "react";

import type { SettingId } from "../base/address.ts";
import { useSaved } from "../base/loaded.ts";
import type { Loaded } from "../base/loaded.ts";
import { Alert } from "../kit/Alert.tsx";
import { NOT_LOADED } from "./setting-state.ts";
import type { SettingState } from "./setting-state.ts";
import { SettingsSection } from "./SettingsSection.tsx";

type Form<View> = (props: Readonly<{ view: View; changed: (view: View) => void }>) => ReactNode;

export function LoadedSection<View>({
  id,
  initial,
  loadFailed,
  stateOf,
  Form,
}: Readonly<{
  id: SettingId;
  initial: Loaded<View> | undefined;
  loadFailed: string;
  stateOf: (view: View) => SettingState;
  Form: Form<View>;
}>) {
  const { saved, ready } = useSaved<View>();
  const loaded = saved ?? initial;

  if (loaded?.kind !== "ready") {
    return (
      <SettingsSection id={id} state={loaded === undefined ? null : NOT_LOADED}>
        <Alert text={loadFailed} />
      </SettingsSection>
    );
  }

  return (
    <SettingsSection id={id} state={stateOf(loaded.view)}>
      <Form view={loaded.view} changed={ready} />
    </SettingsSection>
  );
}
