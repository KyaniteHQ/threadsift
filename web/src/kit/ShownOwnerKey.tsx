import { OWNER_KEY } from "../base/access-text.ts";
import { Copyable } from "./Copyable.tsx";
import { UsernameHint } from "./OwnerKeyField.tsx";

function NewOwnerKeyFields({ value }: Readonly<{ value: string }>) {
  return (
    <>
      <UsernameHint />
      <input
        type="password"
        className="sr-only"
        name="new-owner-key"
        autoComplete="new-password"
        tabIndex={-1}
        aria-hidden="true"
        defaultValue={value}
      />
    </>
  );
}

export function ShownOwnerKey({ value }: Readonly<{ value: string }>) {
  return (
    <>
      <p className="text-body">{OWNER_KEY.save}</p>
      <NewOwnerKeyFields value={value} />
      <Copyable label={OWNER_KEY.title} value={value} />
    </>
  );
}
