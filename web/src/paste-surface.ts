import { useContext, useLayoutEffect, useState } from "react";
import type { RefObject } from "react";

import { NOTHING } from "../../src/core/contract/nothing.ts";
import { FieldVoiceContext } from "./field-voice-context.ts";
import { attachHost } from "./surface-host.ts";

function followPaste(host: HTMLElement, box: HTMLElement) {
  const place = () => {
    const { left, bottom, width } = box.getBoundingClientRect();
    host.style.setProperty("--paste-left", `${String(left)}px`);
    host.style.setProperty("--paste-bottom", `${String(bottom)}px`);
    host.style.setProperty("--paste-width", `${String(width)}px`);
  };
  place();
  const observer = new ResizeObserver(place);
  observer.observe(box);
  window.addEventListener("resize", place);
  document.addEventListener("scroll", place, true);
  return () => {
    observer.disconnect();
    window.removeEventListener("resize", place);
    document.removeEventListener("scroll", place, true);
  };
}

export function usePasteSurface(box: RefObject<HTMLElement | null>) {
  const surface = useContext(FieldVoiceContext)?.surface ?? null;
  const [host] = useState(() => {
    const node = document.createElement("div");
    node.className = "paste-surface";
    return node;
  });

  useLayoutEffect(() => {
    const field = box.current;
    if (field === null) return NOTHING;
    attachHost(host, surface ?? field);
    return surface === null ? NOTHING : followPaste(host, field);
  }, [box, host, surface]);

  useLayoutEffect(
    () => () => {
      host.remove();
    },
    [host],
  );
  return { host, modal: surface !== null };
}
