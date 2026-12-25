import { FILTERS_LOADING } from "../base/text.ts";
import { Ghosts } from "./Ghosts.tsx";

const BARS = [0, 1, 2, 3, 4] as const;

export function LoadingFilters() {
  return (
    <Ghosts label={FILTERS_LOADING}>
      <div className="fl-group fl-bones bones" aria-hidden="true">
        {BARS.map((at) => (
          <i key={at} />
        ))}
      </div>
    </Ghosts>
  );
}
