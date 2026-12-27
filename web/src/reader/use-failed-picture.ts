import { useCallback, useState } from "react";

export function useFailedPicture() {
  const [failed, setFailed] = useState(false);

  const fail = useCallback(() => {
    setFailed(true);
  }, []);

  return { failed, fail };
}
