import { useInSetting } from "./setting-context.ts";
import { NamedPart, SETTING_NAME } from "./SettingParts.tsx";
import type { Named } from "./SettingParts.tsx";
import { FIELD_TEXT } from "./text.ts";

export function FieldTop({
  control,
  marked = false,
  ...named
}: Readonly<Named & { control: string; marked?: boolean }>) {
  const inSetting = useInSetting();
  const label = (
    <label className={inSetting ? SETTING_NAME : "label"} htmlFor={control}>
      {named.name}
      {marked ? <span aria-hidden="true">{FIELD_TEXT.mark}</span> : null}
    </label>
  );

  return inSetting || named.help !== undefined ? <NamedPart {...named}>{label}</NamedPart> : label;
}
