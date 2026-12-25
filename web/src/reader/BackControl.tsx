import { Icon } from "../kit/Icon.tsx";

export function BackControl({ page, close }: Readonly<{ page: string; close: () => void }>) {
  return (
    <button type="button" className="btn btn-plain rd-back" onClick={close}>
      <Icon name="back" className="ic" />
      <span className="rd-back-name">{page}</span>
    </button>
  );
}
