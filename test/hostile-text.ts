const PIECES = [
  "word",
  " ",
  "\n",
  "\n\n",
  "\t",
  "    ",
  "- ",
  "1. ",
  "> ",
  "`",
  "```\n",
  "*",
  "|",
  "\\",
  String.raw`\[`,
  "!",
  "[",
  "]",
  "<!--",
  "<b>",
  "<div>\n",
  "<script>",
  "%%",
  "[1]",
  "---\n",
  "[[Index]]",
  "![[Index]]",
  "![x](https://e.test/p.png)",
  "[x](obsidian://new?file=a)",
  "[x]: obsidian://new\n",
  "[x][x]",
  "<obsidian://new>",
];

export function drawing(seed: number): (below: number) => number {
  let state = seed;

  return (below) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) % 2_147_483_648;

    return Math.floor((Math.abs(state) / 2_147_483_648) * below);
  };
}

export function hostileText(draw: (below: number) => number): string {
  return Array.from({ length: 2 + draw(9) }, () => PIECES[draw(PIECES.length)]).join("");
}
