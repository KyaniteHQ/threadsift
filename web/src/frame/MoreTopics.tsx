import { FEWER_TOPICS, MORE_TOPICS } from "../base/text.ts";

export function MoreTopics({ all, toggle }: Readonly<{ all: boolean; toggle: () => void }>) {
  return (
    <button type="button" className="btn btn-quiet" aria-expanded={all} onClick={toggle}>
      {all ? FEWER_TOPICS : MORE_TOPICS}
    </button>
  );
}
