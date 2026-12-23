import { useEffect, useState } from "react";

export function topmostModal(): HTMLElement | null {
  return [...document.querySelectorAll<HTMLElement>("dialog:modal")].at(-1) ?? null;
}

export function useTopmostModal(): HTMLElement | null {
  const [modal, setModal] = useState(topmostModal);

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setModal(topmostModal());
    });

    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["open"],
    });

    return () => {
      observer.disconnect();
    };
  }, []);

  return modal;
}
