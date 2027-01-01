const BLOCKS =
  "address, article, aside, details, div, figcaption, figure, footer, h1, h2, h3, h4, h5, h6, header, main, nav, p, section, summary";

const KEPT_APART = "a, blockquote, dl, hr, iframe, li, ol, pre, table, ul";

const HEADINGS = "h1, h2, h3, h4, h5, h6";

function isTeaser(link: Element): boolean {
  return (
    link.querySelector(BLOCKS) !== null &&
    link.querySelector(KEPT_APART) === null &&
    (link.querySelector("img") !== null || (link.textContent ?? "").trim() !== "")
  );
}

export function joinTeaserLinks(document: Document): boolean {
  const teasers = [...document.querySelectorAll("a[href]")].filter((link) => isTeaser(link));

  for (const link of teasers) {
    const wrapper = link.querySelector("p") === null ? "div" : "p";

    for (const part of link.querySelectorAll(`${BLOCKS}, br`)) {
      part.before(" ");

      while (part.firstChild !== null) part.before(part.firstChild);

      part.replaceWith(" ");
    }

    if (link.closest(HEADINGS) === null) {
      const block = document.createElement(wrapper);

      link.replaceWith(block);
      block.append(link);
    }
  }

  return teasers.length > 0;
}
