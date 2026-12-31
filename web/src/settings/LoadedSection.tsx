import { useCallback } from "react";
import type { ComponentProps, ReactNode } from "react";

import type { Loaded } from "../base/loaded.ts";
import { useException } from "../base/setting-context.ts";
import type { Exception } from "../base/setting-exceptions.ts";
import { Alert } from "../kit/Alert.tsx";
import { SettingsSection } from "./SettingsSection.tsx";
import { useFreshSection } from "./use-fresh-part.ts";
import type { ReadPart } from "./use-fresh-part.ts";

type Form<View> = (props: Readonly<{ view: View; changed: (view: View) => void }>) => ReactNode;

interface Part<View> extends Pick<ComponentProps<typeof SettingsSection>, "id" | "help"> {
  readonly initial: Loaded<View> | undefined;
  readonly read: ReadPart<View>;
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
  read,
  loadFailed,
  after,
  exception,
  Form,
}: Readonly<Part<View>>) {
  const { view: shown, apply } = useFreshSection(initial, read);

  const changed = useCallback(
    (view: View) => {
      apply(view);
      after?.(view);
    },
    [after, apply],
  );

  return (
    <SettingsSection id={id} help={help} pending={initial === undefined}>
      {shown === null ? (
        <Alert text={loadFailed} />
      ) : (
        <>
          {exception === undefined ? null : <SettingException exception={exception(shown)} />}
          <Form view={shown} changed={changed} />
        </>
      )}
    </SettingsSection>
  );
}
