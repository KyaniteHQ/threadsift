import type { SeedHighlight, SeedItem } from "./seed-types.ts";

export const ARTICLE_ITEMS: ReadonlyArray<SeedItem> = [
  {
    key: "backups",
    picture: "restore",
    url: "https://homelab-notes.example/restore-drill",
    page: {
      title: "A backup you have not restored is a hope",
      author: "Homelab Notes",
      markdown:
        "Every month I restore one random folder from the off-site copy onto a spare disk and compare checksums against the original. It takes twenty minutes, and it is the only part of my backup routine that has ever surprised me.\n\n## What the drill caught\n\nIn eight months it found two things: a job that skipped hidden folders, and a retention rule that had quietly dropped a year of photos. Both jobs reported success every night.\n\n> A backup is finished when a restore has worked once, not when the job reports success.\n\n## How to run one\n\nPick the folder with a dice roll, so the drill does not drift toward the folders you already trust. Restore it to a spare disk, never over the original. Compare checksums, not file counts, because a count hides a file that restored empty. Write down the date and the result in a plain text file, and put the next drill in your calendar before you close the terminal.",
    },
    digest: {
      title: "A monthly restore drill catches what a backup job reports as success",
      topic: "Home servers",
      tags: ["backups", "checksums"],
      keyPoints: [
        "Compare checksums after the restore, not file counts.",
        "A retention rule had dropped a year of photos without an error.",
      ],
    },
  },
  {
    key: "ups",
    picture: "ups",
    url: "https://homelab-notes.example/ups-sizing",
    page: {
      title: "Sizing a UPS for a small rack",
      author: "Homelab Notes",
      markdown:
        "Size a UPS by what the rack draws at the wall, not by the label on each machine. The labels state the worst case the power supply can deliver, and a small home rack almost never gets near it.\n\n## What I measured\n\nI put a plug-in power meter between the wall and the rack and read it once a day for a week. The rack idled at 94 W and peaked at 131 W during the nightly backup. The labels added up to 220 W, so the measured peak was about 40% under the sum of the labels.\n\n## What to buy\n\nA unit rated for roughly twice the measured peak gives you room to add a machine and still holds the rack long enough to shut it down cleanly. A larger unit costs more, runs its fans more, and its battery ages the same either way.\n\nRead the meter again after any change to the rack, because the number you buy against is the number you measured.",
    },
    digest: {
      title: "Sizing a UPS by measured draw instead of the label",
      topic: "Home servers",
      tags: ["power draw", "ups"],
      keyPoints: ["A smaller unit covered the measured load with room to spare."],
    },
  },
  {
    key: "vacuum",
    picture: "vacuum",
    url: "https://sqlite-notes.example/vacuum-into",
    page: {
      title: "VACUUM INTO as a backup",
      author: "SQLite Notes",
      markdown:
        "`VACUUM INTO` writes a compact copy of a live SQLite database to a new file, and it is the simplest backup command the engine offers.\n\n```sql\nVACUUM INTO '/backups/library-2026-11-20.db';\n```\n\n## Why it works as a backup\n\nThe copy is a consistent snapshot, because the statement runs inside a read transaction. Writers wait only for a moment, and the copy is smaller than the original because free pages are left out. A file copy of a database in WAL mode can miss pages that live only in the log, and this command cannot.\n\n## What to check\n\nThe target file must not exist, so a script should name each copy with the date. Open the copy and run `PRAGMA integrity_check` before you trust it, and keep the last few copies instead of overwriting one. Restore the newest copy onto a spare machine once in a while, so you know the procedure works before you need it.",
    },
    digest: {
      title: "VACUUM INTO as a backup that does not block writers",
      topic: "Databases",
      tags: ["sqlite", "backups"],
      keyPoints: ["The copy is smaller than the original file."],
    },
  },
  {
    key: "margins",
    picture: "margins",
    url: "https://kerning.example/optical-margins",
    page: {
      title: "Optical margins",
      author: "Kerning",
      markdown:
        "Hanging punctuation moves quotation marks and hyphens outside the text block, so the edge of the column looks straight even when a line starts with a quote. Print has done this for centuries, and the web is still catching up.\n\n## What browsers do\n\n`hanging-punctuation` works in Safari only. Chrome and Firefox ignore it, so the effect is an enhancement, not a requirement, and the page must still read well without it.\n\n## A fallback\n\nFor a pull quote you control, a negative `text-indent` of one character width gives the same result in every browser. Set it only on the elements that start with a quotation mark, and test it with a screen reader, because a changed first character must not change what is announced.\n\n> Optical alignment is about the eye, not the box. The box stays where it is, and the ink moves.\n\nMeasure the result at a narrow width as well, since the gain is largest in short lines.",
    },
    digest: {
      title: "Optical margin alignment in a web reading column",
      topic: "Typography",
      tags: ["hyphenation", "measure"],
      keyPoints: ["`hanging-punctuation` works in Safari only."],
    },
  },
  {
    key: "versions",
    picture: "versions",
    url: "https://localfirst.example/show-both-versions",
    page: {
      title: "Show both versions",
      author: "Local First",
      markdown:
        "When two devices edit one note offline, a merge that picks a winner loses an edit. Whichever rule you choose, one person finds a sentence missing the next morning, and they do not trust the app after that.\n\n## Show both\n\nShow both versions side by side and let the person choose. It costs one screen, and it removes the largest class of support requests we had in the first year.\n\n## What the screen needs\n\n- The two versions, each labeled with the device and the time of its last edit.\n- A choice to keep one, or to keep both as separate notes.\n- No timer. The conflict waits until the person looks at it.\n\nThe rest of the work is storing enough history to show the older version. A short log of changes per note is enough, and it doubles as the undo list.\n\nWe expected people to dislike the extra step. Most of them chose in a few seconds, and almost none asked for an automatic merge afterwards.",
    },
    digest: {
      title: "Show both versions of a conflicting note and let the person choose",
      topic: "Local-first software",
      tags: ["conflicts", "sync"],
      keyPoints: ["Side-by-side versions replace a clever merge."],
    },
  },
  {
    key: "log",
    picture: "log",
    url: "https://localfirst.example/an-append-only-log",
    page: {
      title: "Why we replaced the sync engine with a log",
      author: "Local First",
      markdown:
        "An append-only log of changes per device is easier to reason about than a merged document. Each device writes only its own log, so two devices never write the same file and a sync tool has nothing to merge.\n\n## Replay\n\nReplaying the log rebuilds any note at any point in time. A device that was offline for a month catches up in one pass: it reads the other logs from the last position it saw and applies them in order.\n\n## Costs\n\nThe log grows without bound, so each device writes a snapshot every few thousand entries and drops the entries before it. Deleting a note is another entry, not a removal, until every device has seen it.\n\n> The document is a view. The log is the data.\n\nWe replaced a merge engine of about four thousand lines with a log reader of about four hundred, and the bugs we had after that were bugs of ordinary code, not of distributed state.",
    },
    digest: {
      title: "An append-only log per device in place of a merged document",
      topic: "Local-first software",
      tags: ["sync", "logs"],
      keyPoints: ["Replaying the log rebuilds any note."],
    },
  },
  {
    key: "stabilizers",
    picture: "keyboard",
    url: "https://keebworkshop.example/stabilizer-tuning",
    page: {
      title: "Tuning a stabilizer in five minutes",
      author: "Keeb Workshop",
      markdown:
        "Clip the stabilizer legs, add a thin film of grease to the wire ends, and seat the wire fully in the housing before you press the keycap on. The whole job takes five minutes per board once you have done it twice.\n\n## Why it rattles\n\nMost rattle comes from a wire that is only half seated. The wire should click into both housings and sit flat. A wire that rides up on one side taps the plastic on every keypress.\n\n## Steps\n\n1. Clip the small plastic legs with flush cutters, then sand the stubs flat.\n2. Put a rice grain of dielectric grease on each wire end, not on the housing.\n3. Push the wire into the housing until it clicks, and check that it sits level.\n4. Press the keycap on, and tap the key at the far end of the bar.\n\nIf it still rattles, the wire is bent. Lay it on a flat surface and straighten it before you try again.",
    },
    digest: {
      title: "Tuning a rattling stabilizer in five minutes",
      topic: "Keyboards",
      tags: ["stabilizers"],
      keyPoints: ["Seat the wire fully before you press the keycap on."],
    },
  },
  {
    key: "code",
    url: "https://localfirst.example/tidewater",
    page: {
      title: "Tidewater, a folder in step on every device",
      author: "Local First",
      markdown:
        'Tidewater keeps one folder the same on all your devices with a log per device. Start with [Install](#install), then [Settings](#settings). The [size limit](#größe-und-grenzen) has a section of its own, and so has [an update](#install-1).\n\n## Install\n\n```sh\n# macOS and Linux\ncurl --fail --silent --show-error --location https://tidewater.example/releases/latest/download/tidewater-linux-x86_64.tar.gz | tar --extract --gzip --directory "$HOME/.local/bin"\ntidewater --version\n```\n\n> [!NOTE]\n> The first start reads the whole folder once. Later starts read only the log.\n\nCall it from a program when you need the changes themselves:\n\n```ts\nimport { openLog, type Change } from "tidewater";\n\nconst KEPT_DAYS = 30;\n\n// Replays every change since the last snapshot.\nexport async function replay(folder: string, onChange: (change: Change) => void): Promise<number> {\n  const log = await openLog(`${folder}/.tidewater`, { readOnly: true, maxAge: KEPT_DAYS * 86_400_000 });\n  let count = 0;\n\n  for await (const change of log.since(log.snapshot)) {\n    if (change.kind === "deleted") continue;\n    onChange(change);\n    count += 1;\n  }\n\n  await log.close();\n  return count;\n}\n```\n\n> [!TIP]\n> Run `tidewater check` after you move the folder. It compares checksums and changes nothing.\n\n## Settings\n\nSettings live in `tidewater.json` beside the log.\n\n```json\n{\n  "folder": "~/notes",\n  "snapshotEvery": 2000,\n  "ignore": ["*.tmp", ".DS_Store"],\n  "encrypt": true\n}\n```\n\n> [!IMPORTANT]\n> Both devices need the same `encrypt` value. A device with another value refuses the log.\n\n```python\nfrom pathlib import Path\n\ndef unread(folder: Path, seen: set[str]) -> list[Path]:\n    """Logs that this device has not read."""\n    return [log for log in folder.glob("*.log") if log.stem not in seen]\n```\n\n> [!WARNING]\n> Do not open one log from two programs.\n>\n> ```sh\n> tidewater status --watch\n> ```\n\n```diff\n-  "snapshotEvery": 500,\n+  "snapshotEvery": 2000,\n   "encrypt": true\n```\n\n> [!caution] Deleting the log\n> A deleted log cannot be made again. Copy it first.\n\n## Größe und Grenzen\n\nA log holds 4 GB at most. The output of a full one:\n\n```\ntidewater: log is full (4294967296 bytes)\ntidewater: run `tidewater snapshot` and start again\n```\n\n> Note that a quote that only begins with a word stays a quote.\n\n## How large a log grows\n\nA log of $n$ changes with $s$ bytes each takes $S = n \\cdot s + h$, where $h$ is the header. Packing changes that to $S_{z} = \\frac{n \\cdot s}{r} + h$ for a ratio $r > 1$. A disk for $80 and one for $140 both hold it.\n\n$$\nE[S] = \\sum_{i=1}^{n} p_i \\, s_i + \\int_0^{T} \\lambda(t) \\, e^{-t / \\tau} \\, dt\n$$\n\nFor a folder with $k$ devices the worst case adds up over all of them:\n\n$$\nS_{\\max} = \\underbrace{\\sum_{j=1}^{k} \\sum_{i=1}^{n_j} s_{ij}}_{\\text{changes}} + \\underbrace{\\left( \\prod_{j=1}^{k} \\left( 1 + \\varepsilon_j \\right) - 1 \\right) \\cdot \\sqrt{\\frac{1}{k} \\sum_{j=1}^{k} \\left( n_j - \\bar{n} \\right)^2}}_{\\text{clock skew}} + k \\, h\n$$\n\n| Devices | Size |\n|---|---|\n| $k = 1$ | $n s + h$ |\n| $k = 2$ | $\\approx 2 \\, n s$ |\n\n```math\n\\begin{pmatrix} n_1 \\\\ n_2 \\end{pmatrix} = \\begin{pmatrix} 1 & 0 \\\\ \\alpha & 1 - \\alpha \\end{pmatrix} \\begin{pmatrix} m_1 \\\\ m_2 \\end{pmatrix}\n```\n\n> [!NOTE]\n> The ratio $r$ falls to about $\\sqrt{2}$ for pictures.\n\n## Install\n\nBefore you update:\n\n- [x] Copy the folder to another disk\n- [x] Run `tidewater check`\n- [ ] Stop tidewater on every device\n- [ ] Read the [release notes](#release-notes)\n\n## How a change travels\n\n```mermaid\nflowchart LR\n  edit([A file changes]) --> log[Log of this device]\n  log --> folder[(Shared folder)]\n  folder --> read{Log already read?}\n  read -- no --> replay[Replay the changes]\n  read -- yes --> wait[Wait for the next change]\n  replay --> done([Folder in step])\n```\n\nAn older drawing of the same thing, as its author left it:\n\n```mermaid\nflowchart LR\n  edit --> [log\n```',
    },
    digest: {
      title: "Keep a folder in step on every device with one log per device",
      topic: "Local-first software",
      tags: ["sync", "logs"],
      keyPoints: ["Copy the log before you delete it, because it cannot be made again."],
    },
  },
];

export const HIGHLIGHTS: ReadonlyArray<SeedHighlight> = [
  { key: "stabilizers", exact: "Most rattle comes from a wire that is only half seated." },
  { key: "backups", exact: "In eight months it found two things" },
];

export const NOTES: ReadonlyMap<string, string> = new Map([
  ["stabilizers", "Seat the wire again on the second board before lubing the switches."],
  ["backups", "Add a calendar reminder for the first Sunday of the month."],
]);
