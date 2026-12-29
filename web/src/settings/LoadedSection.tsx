import { useCallback } from "react";
import type { ComponentProps, ReactNode } from "react";

import type { Loaded } from "../base/loaded.ts";
import { useSaved } from "../base/loaded.ts";
import { useException } from "../base/setting-context.ts";
import type { Exception } from "../base/setting-exceptions.ts";
import { Alert } from "../kit/Alert.tsx";
import { SettingsSection } from "./SettingsSection.tsx";

type Form<View> = (props: Readonly<{ view: View; changed: (view: View) => void }>) => ReactNode;

interface Part<View> extends Pick<ComponentProps<typeof SettingsSection>, "id" | "help"> {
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

export function LoadedSection<View>({
  id,
  help,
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

  return (
    <SettingsSection id={id} help={help} pending={initial === undefined}>
      {loaded?.kind === "ready" ? (
        <>
          {exception === undefined ? null : <SettingException exception={exception(loaded.view)} />}
          <Form view={loaded.view} changed={changed} />
        </>
      ) : (
        <Alert text={loadFailed} />
      )}
    </SettingsSection>
  );
}
