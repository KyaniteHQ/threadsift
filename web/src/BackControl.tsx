import { Icon } from "./Icon.tsx";
import { BACK_SHORT } from "./reader-text.ts";

export function BackControl({ page, close }: Readonly<{ page: string; close: () => void }>) {
  return (
    <button type="button" className="btn btn-plain rd-back" onClick={close}>
      <Icon name="left" className="ic" />
      <span className="rd-back-long">{page}</span>
      <span className="rd-back-short" hidden>
        {BACK_SHORT}
      </span>
    </button>
  );
}
