import { LIBRARY_PATH } from "../base/address.ts";
import { useRoute } from "../base/navigate-context.ts";
import { pageNameAt } from "../base/pages.ts";
import { Icon } from "../kit/Icon.tsx";

export function BackControl({ close }: Readonly<{ close: () => void }>) {
  const { back } = useRoute();

  return (
    <button type="button" className="btn btn-plain rd-back" onClick={close}>
      <Icon name="back" className="ic" />
      <span className="rd-back-name">{pageNameAt(back ?? LIBRARY_PATH)}</span>
    </button>
  );
}
