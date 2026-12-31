import { CHOOSE_FILE } from "../base/text.ts";
import { ICON_BUTTON_CLASS } from "../kit/button-class.ts";
import { Icon } from "../kit/Icon.tsx";
import { useFilePicker } from "../kit/use-file-picker.ts";

export function FileButton({
  locked,
  choose,
}: Readonly<{ locked: boolean; choose: Parameters<typeof useFilePicker>[0] }>) {
  const { picker, open, read } = useFilePicker(choose, !locked);

  return (
    <>
      <button
        type="button"
        className={ICON_BUTTON_CLASS}
        aria-label={CHOOSE_FILE}
        title={CHOOSE_FILE}
        aria-disabled={locked || undefined}
        onClick={open}
      >
        <Icon name="file" />
      </button>
      <input
        ref={picker}
        type="file"
        hidden
        accept=".csv,.txt,.html,.htm,text/csv,text/plain,text/html"
        tabIndex={-1}
        onChange={read}
      />
    </>
  );
}
