import { useCallback } from "react";

import { useNavigate } from "./navigate-context.ts";
import { useInternalLink } from "./routing.ts";

export function useFollow(to: string) {
  const navigate = useNavigate();

  return useInternalLink(
    useCallback(() => {
      navigate(to);
    }, [navigate, to]),
  );
}
