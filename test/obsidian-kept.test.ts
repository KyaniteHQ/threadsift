import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { useObsidian } from "../web/src/use-obsidian.ts";
import { answering, drawnHook, pressed } from "./hook-page.ts";
import { withFreshStorage } from "./note-storage.ts";
import { drawn, reactPage } from "./react-page.ts";

const NONE = { mode: "none", folderAvailable: true, token: "none" } as const;
const GITHUB = {
  mode: "github",
  folderAvailable: true,
  repository: "owner/vault",
  branch: "main",
  token: "saved",
} as const;

describe("what the Obsidian form keeps when it sends", () => {
  const page = reactPage();

  withFreshStorage();

  it("keeps a typed Git token through a folder save and through a removal", async (t) => {
    const answerWith = answering(t, () =>
      Response.json({
        mode: "folder",
        folderAvailable: true,
        folder: "/vault",
        conflicts: [],
        token: "none",
      }),
    );

    const { form, close } = await drawnHook(page, () => useObsidian(GITHUB, mock.fn()));

    form().token.set("typed-git-token");
    form().setMode("folder");
    form().folder.set("/vault");
    await drawn();
    form().submit();
    await drawn();
    await drawn();
    assert.equal(form().token.value, "typed-git-token");
    answerWith(() => Response.json(NONE));
    pressed(form().buttons, "remove");
    await drawn();
    await drawn();
    assert.equal(form().token.value, "typed-git-token");
    await close();
  });

  it("clears the Git token after its own save", async (t) => {
    answering(t, () =>
      Response.json({
        mode: "github",
        folderAvailable: true,
        repository: "owner/vault",
        branch: "main",
        token: "saved",
      }),
    );

    const { form, close } = await drawnHook(page, () => useObsidian(NONE, mock.fn()));

    form().repository.set("owner/vault");
    form().token.set("typed-git-token");
    await drawn();
    form().submit();
    await drawn();
    await drawn();
    assert.equal(form().token.value, "");
    await close();
  });
});
