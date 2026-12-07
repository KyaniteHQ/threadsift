---
name: threadsift-setup
description: >-
  Use this skill when the owner says "set up threadsift" or "update threadsift"
  or in a new owner’s first conversation, until the skill `threadsift` is saved
  and enabled for this Bot. It installs the Threadsift files and saves that skill.
---
# Threadsift setup

This skill installs the Threadsift files and saves the skill `threadsift`, which holds every rule of the bot, in the skill library. The library is shared by all of the owner’s Bots, and a Bot can load a saved skill only when it is enabled for that Bot.

1. Look for `threadsift` with the skill tool. When it is saved and enabled for this Bot, stop and follow that skill instead. When it is saved but not enabled for this Bot, tell the owner in one sentence to open Connect apps in the sidebar, select the connected count next to the title, enable `threadsift` under Private skills and say "set up threadsift" again, and stop.
2. When `~/threadsift/threadsift.sh` exists, run `~/threadsift/threadsift.sh skill-staged`. On `staged <tag>`, go to step 5.
3. When `~/threadsift/VERSION` exists and nothing is staged, the Threadsift files are already on this bot’s computer, which all of the owner’s Bots share, but this Bot has no saved skill `threadsift` (step 1). Go on with step 4: when `VERSION` names the release of the line, the line fetches only the skill again and changes no other file.
4. Install the pinned release with this exact line. It downloads into a private folder, checks every file there and replaces the installed files only after every check passed. On a fresh computer it installs the release; when `VERSION` already names this release, it fetches only the skill again:
   ```bash
   TAG=bot-v19 SUMS_SHA256=bbe6b34c0058dc0f3b316b4b21a759223dad2c1d434cc1f48566704ce41f512f SKILL_SHA256=e2c2125a811e659fc79406cd39cebbf9c16758927e9a9d84492e9533e31a04fb; (set -e; umask 077; mkdir -p ~/threadsift/state; chmod 700 ~/threadsift; cd ~/threadsift; exec 9> state/install.lock; flock -w 30 9; fresh=1; if [ -e VERSION ]; then [ "$(cat VERSION)" = "$TAG" ] || { echo "threadsift is already installed here"; exit 1; }; fresh=; fi; s=$(mktemp -d .stage-XXXXXXXX); trap 'rm -rf -- "$s"' EXIT; b=https://raw.githubusercontent.com/KyaniteHQ/threadsift/$TAG/bot; get() { curl --disable -fsS --proto =https --max-redirs 0 --max-time 7 --max-filesize 1048576 -o "$s/$2" "$b/$1"; }; get skills/threadsift/SKILL.md SKILL.md; echo "$SKILL_SHA256  $s/SKILL.md" | sha256sum -c -; if [ -n "$fresh" ]; then get SHA256SUMS SHA256SUMS; get setup.md setup.md; get update.md update.md; get scripts/threadsift.sh threadsift.sh; echo "$SUMS_SHA256  $s/SHA256SUMS" | sha256sum -c -; (cd "$s"; sha256sum -c SHA256SUMS); chmod 700 "$s/threadsift.sh"; for f in SHA256SUMS setup.md update.md threadsift.sh; do mv -T -- "$s/$f" "$f"; done; fi; mkdir -p skill; mv -T -- "$s/SKILL.md" skill/SKILL.md; echo "$SKILL_SHA256" > "$s/skill-sha"; mv -T -- "$s/skill-sha" state/skill-sha; if [ -n "$fresh" ]; then echo "$TAG" > "$s/VERSION"; mv -T -- "$s/VERSION" VERSION; fi)
   ```
   When it prints "threadsift is already installed here", the installed files are of another release: install nothing, tell the owner in one sentence to say "update threadsift", and stop. When it prints another error or ends with a non-zero status, tell the owner in one sentence and stop; it changed no installed file. Then run `~/threadsift/threadsift.sh skill-staged`. On `none`, tell the owner in one sentence and stop.
5. Save the skill `threadsift` in the skill library with the skill tool from `~/threadsift/skill/SKILL.md`, read in pages when large: its frontmatter name and description, its body unchanged. When the skill tool reports an error or a refusal, keep `~/threadsift/skill/SKILL.md`, tell the owner in one sentence, and stop; saying "set up threadsift" tries again.
6. After the skill tool reports that the save succeeded, read the library back with the skill tool: `threadsift` must be saved and enabled for this Bot. When it is not, keep the stage, tell the owner in one sentence to enable it as step 1 says, and stop. Otherwise run `~/threadsift/threadsift.sh skill-saved <tag>` with the tag `skill-staged` printed.
7. For "set up threadsift" or a new owner’s first conversation, follow `~/threadsift/setup.md`. For "update threadsift", follow `~/threadsift/update.md`.
