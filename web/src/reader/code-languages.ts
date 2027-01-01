const ALIASES: Readonly<Record<string, string>> = {
  Bash: "bash",
  C: "c h",
  "C#": "csharp cs c#",
  "C++": "cpp c++ cc cxx hpp",
  CSS: "css",
  CSV: "csv",
  Diff: "diff patch",
  Dockerfile: "dockerfile docker",
  Elixir: "elixir ex exs",
  Go: "go golang",
  GraphQL: "graphql gql",
  Haskell: "haskell hs",
  HCL: "hcl",
  HTML: "html htm",
  INI: "ini",
  Java: "java",
  JavaScript: "javascript js mjs cjs node",
  JSON: "json jsonc json5 jsonl",
  JSX: "jsx",
  Kotlin: "kotlin kt kts",
  LaTeX: "latex tex",
  Lua: "lua",
  Makefile: "makefile make",
  Markdown: "markdown md mdx",
  Math: "math",
  Mermaid: "mermaid",
  Nix: "nix",
  PHP: "php",
  PowerShell: "powershell pwsh ps1",
  Python: "python py python3",
  R: "r",
  Ruby: "ruby rb",
  Rust: "rust rs",
  Scala: "scala",
  SCSS: "scss sass",
  Shell: "shell sh zsh fish",
  SQL: "sql",
  Svelte: "svelte",
  Swift: "swift",
  Terminal: "console shell-session shellsession terminal",
  Terraform: "terraform tf",
  Text: "text txt plain plaintext",
  TOML: "toml",
  TSX: "tsx",
  TypeScript: "typescript ts mts cts",
  Vue: "vue",
  XML: "xml svg",
  YAML: "yaml yml",
  Zig: "zig",
};

const NAMES: ReadonlyMap<string, string> = new Map(
  Object.entries(ALIASES).flatMap(([name, aliases]) =>
    aliases.split(" ").map((alias) => [alias, name] as const),
  ),
);

const ATTRIBUTES = /[,:;{].*$/u;

export interface CodeLanguage {
  readonly key: string;
  readonly name: string;
}

export function codeLanguageOf(written: string): CodeLanguage | null {
  if (written === "") return null;

  const key = written.replace(ATTRIBUTES, "").toLowerCase();

  return { key, name: NAMES.get(key) ?? written };
}
