import { Toast as Base } from "@base-ui/react/toast";
import type { ReactNode } from "react";

import { FLOAT_CLASS, PORTAL_ROOT } from "./float.ts";
import { Icon } from "./Icon.tsx";
import { TOAST } from "./panel-dom.ts";
import { CLOSE_LABEL } from "./text.ts";
import { useTopmostModal } from "./topmost-modal.ts";

export interface ToastMessage {
  readonly text: string;
  readonly timeoutMs: number;
  readonly action?: Readonly<{ label: string; run: () => void }>;
}

const TOASTS = Base.createToastManager();

const SHOWN_AT_ONCE = 3;

export function showToast({ text, timeoutMs, action }: ToastMessage): () => void {
  const id = TOASTS.add({
    title: text,
    timeout: timeoutMs,
    actionProps: action && {
      children: action.label,
      onClick: () => {
        TOASTS.close(id);
        action.run();
      },
    },
  });

  return () => {
    TOASTS.close(id);
  };
}

function ToastList() {
  const { toasts } = Base.useToastManager();

  return toasts.map((toast) => (
    <Base.Root
      key={toast.id}
      {...TOAST}
      toast={toast}
      className={`${FLOAT_CLASS} rounded-r3 text-meta leading-label`}
    >
      <Base.Content className="flex items-center gap-s2 py-s2 pr-s2 pl-s4">
        <Base.Title className="m-0 grow text-meta font-[500]" />
        <Base.Action className="btn" />
        <Base.Close className="btn btn-plain btn-icon" aria-label={CLOSE_LABEL}>
          <Icon name="close" className="ic" />
        </Base.Close>
      </Base.Content>
    </Base.Root>
  ));
}

export function ToastProvider({ children }: Readonly<{ children: ReactNode }>) {
  const modal = useTopmostModal();

  return (
    <Base.Provider limit={SHOWN_AT_ONCE} toastManager={TOASTS}>
      {children}
      <Base.Portal container={modal ?? PORTAL_ROOT}>
        <Base.Viewport className="fixed inset-x-s4 bottom-s4 z-(--z-popover) mx-auto flex max-w-pop flex-col gap-s2">
          <ToastList />
        </Base.Viewport>
      </Base.Portal>
    </Base.Provider>
  );
}
