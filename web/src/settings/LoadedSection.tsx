import { useCallback } from "react";
import type { ReactNode } from "react";

import type { SettingId } from "../base/address.ts";
import { useException } from "../base/setting-context.ts";
import type { Exception } from "../base/setting-exceptions.ts";
import { Alert } from "../kit/Alert.tsx";
import type { Loaded } from "./settings-load-types.ts";
import { SettingsSection } from "./SettingsSection.tsx";
import { useSaved } from "./use-settings-load.ts";

type Form<View> = (props: Readonly<{ view: View; changed: (view: View) => void }>) => ReactNode;

interface Part<View> {
  readonly initial: Loaded<View> | undefined;
  readonly loadFailed: string;
  readonly after?: (view: View) => void;
  readonly exception?: (view: View) => Exception | null;
  readonly Form: Form<View>;
}

export function SettingException({ exception }: Readonly<{ exception: Exception | null }>) {
  useException(exception);

  return null;
}

export function LoadedPart<View>({
  initial,
  loadFailed,
  after,
  exception,
  Form,
}: Readonly<Part<View>>) {
  const { saved, ready } = useSaved<View>();
  const loaded = saved ?? initial;

  const changed = useCallback(
    (view: View) => {
      ready(view);
      after?.(view);
    },
    [after, ready],
  );

  return loaded?.kind === "ready" ? (
    <>
      {exception === undefined ? null : <SettingException exception={exception(loaded.view)} />}
      <Form view={loaded.view} changed={changed} />
    </>
  ) : (
    <Alert text={loadFailed} />
  );
}

export function LoadedSection<View>({
  id,
  help,
  ...part
}: Readonly<Part<View> & { id: SettingId; help?: string | undefined }>) {
  return (
    <SettingsSection id={id} help={help} pending={part.initial === undefined}>
      <LoadedPart {...part} />
    </SettingsSection>
  );
}
