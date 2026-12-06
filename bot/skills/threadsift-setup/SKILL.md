---
name: threadsift-setup
description: >-
  Use this skill when the owner says "set up threadsift" or "update threadsift"
  or in a new owner’s first conversation, until the skill `threadsift` is saved
  in this bot’s library. It installs the Threadsift files and saves that skill.
---
# Threadsift setup

A routine run loads only a skill saved in this bot’s library, never a skill that came with the template. This skill therefore saves the skill `threadsift`, which holds every rule of the bot, before anything else.

1. When this bot’s library already holds a saved skill named `threadsift`, stop and follow that skill instead.
2. When `~/threadsift/skill/SKILL.md` is missing, fetch the pinned release with this exact line:
   ```bash
   TAG=bot-v19 SUMS_SHA256=108dfa752747bcbda894b602645684522f7c2d432f6b5476a4e194ccf5ae8c41 SKILL_SHA256=97fc0b947bdb068daf88cb1c960dad93176b4ec428e1ca96f45a899f8595919d; (set -e; mkdir -p ~/threadsift/skill ~/threadsift/state; cd ~/threadsift; b=https://raw.githubusercontent.com/KyaniteHQ/threadsift/$TAG/bot; curl -fsSL "$b/SHA256SUMS" -o SHA256SUMS; echo "$SUMS_SHA256  SHA256SUMS" | sha256sum -c -; for f in setup.md update.md scripts/threadsift.sh; do curl -fsSL "$b/$f" -o "${f##*/}" || exit 1; done; sha256sum -c SHA256SUMS; curl -fsSL "$b/skills/threadsift/SKILL.md" -o skill/SKILL.md; echo "$SKILL_SHA256  skill/SKILL.md" | sha256sum -c -; echo "$SKILL_SHA256" > state/skill-sha; chmod 700 . threadsift.sh; echo "$TAG" > VERSION)
   ```
   If any check fails, delete what was fetched, tell the owner, and stop.
3. Run `~/threadsift/threadsift.sh skill-staged`. On `staged <tag>`, save the skill `threadsift` in this bot’s library with the skill tool from `~/threadsift/skill/SKILL.md`, read in pages when large: its frontmatter name and description, its body unchanged. Then run `~/threadsift/threadsift.sh skill-saved <tag>` with the tag it printed. On `none`, tell the owner in one sentence that the skill could not be saved, and stop.
4. For "set up threadsift" or a new owner’s first conversation, follow `~/threadsift/setup.md`. For "update threadsift", follow `~/threadsift/update.md`.
