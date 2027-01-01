import { useCallback } from "react";

import type { FieldState } from "../base/use-form.ts";
import { useGuard, useSubmit } from "../base/use-form.ts";
import type { OwnerSays } from "../data/passkey-api.ts";

export function useOwnerSays(key: FieldState, act: (owner: OwnerSays) => Promise<void>) {
  const { value } = key;
  const withKey = useCallback(() => act({ currentKey: value }), [act, value]);
  const { busy: asking, guard } = useGuard();
  const { busy, onSubmit } = useSubmit(withKey, asking);
  const withPasskey = useCallback(() => {
    if (!busy) guard(() => act("with-passkey"));
  }, [act, busy, guard]);

  return { busy, asking, onSubmit, withPasskey };
}
