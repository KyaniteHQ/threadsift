import temml from "temml";

import "./formula.css";

const TEX_MAX = 10_000;
const DEPTH_MAX = 60;
const PARTS_MAX = 5000;
const PART = /^(?:m[a-z]+|span)$/u;
const DEFINES =
  /\\(?:[egx]?def|let|futurelet|global|long|(?:re)?newcommand|providecommand)(?![a-z])/iu;

const OPTIONS = {
  throwOnError: true,
  trust: false,
  maxExpand: 1000,
  maxSize: [25, 250] satisfies [number, number],
};

function isSafe(part: Element, depth: number): boolean {
  if (depth > DEPTH_MAX || !PART.test(part.localName)) return false;

  if (part.hasAttribute("href") || part.classList.contains("tml-cancelto")) return false;

  part.removeAttribute("id");

  return Array.from(part.children).every((child) => isSafe(child, depth + 1));
}

function isVisible(math: Element): boolean {
  return math.textContent.trim() !== "" || math.querySelector("mspace[mathbackground]") !== null;
}

export function drawFormula(tex: string, block: boolean): Element | null {
  if (tex.length > TEX_MAX || DEFINES.test(tex)) return null;

  const box = document.createElement("span");

  try {
    temml.render(tex, box, { ...OPTIONS, displayMode: block });
  } catch {
    return null;
  }

  const math = box.firstElementChild;

  return box.childNodes.length === 1 &&
    math?.localName === "math" &&
    math.querySelectorAll("*").length <= PARTS_MAX &&
    isSafe(math, 0) &&
    isVisible(math)
    ? math
    : null;
}
