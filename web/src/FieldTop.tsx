import { useInSetting } from "./setting-context.ts";
import { NamedPart, SETTING_NAME } from "./SettingParts.tsx";
import type { Named } from "./SettingParts.tsx";
import { FIELD_TEXT } from "./text.ts";

export function FieldTop({
  control,
  marked = false,
  ...named
}: Readonly<Named & { control: string; marked?: boolean }>) {
  const { name, help, helpId } = named;

  if (useInSetting()) {
    return (
      <NamedPart {...named}>
        <label className={SETTING_NAME} htmlFor={control}>
          {name}
        </label>
      </NamedPart>
    );
  }

  return (
    <>
      <label className="label" htmlFor={control}>
        {name}
        {marked ? <span aria-hidden="true">{FIELD_TEXT.mark}</span> : null}
      </label>
      {help === undefined ? null : (
        <p className="fld-help" id={helpId}>
          {help}
        </p>
      )}
    </>
  );
}
