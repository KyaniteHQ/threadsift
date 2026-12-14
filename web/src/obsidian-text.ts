export const OBSIDIAN_TEXT = {
  title: "Obsidian",
  intro:
    "Writes items, their files, topic pages, the Index and the Log as Markdown to a GitHub branch for your vault. Changes go one way: Threadsift never reads the vault back.",
  containerIntro:
    "Writes items, their files, topic pages, the Index and the Log as Markdown to a GitHub branch or a mounted folder for your vault. Changes go one way: Threadsift never reads the vault back.",
  modeLabel: "Destination",
  githubMode: "GitHub repository",
  folderMode: "Folder",
  folderLabel: "Folder path",
  folderHelp:
    "Enter the absolute path to your mounted Obsidian vault inside the container, such as /vault. Threadsift writes inside a Threadsift folder there. The file system must support hard links.",
  conflict:
    "Skipped {path} because a file Threadsift didn’t write is already there. Move it so Threadsift can write the note.",
  folderPath:
    "A vault mirror path is a symbolic link or isn’t a folder. Replace it with a regular folder and try again.",
  folderFull: "The mounted vault is out of space. Free up space and try again.",
  folderLinks:
    "The mounted file system doesn’t support hard links. Mount one that does and try again.",
  folderFailed: "A file operation in the vault folder failed. Try again.",
  folderConfigured: "The vault folder is saved on this instance.",
  folderVerified: "The mounted folder is writable.",
  folderMissing:
    "That path doesn’t exist in the container. Check the mount and path, then try again.",
  folderPermission:
    "The instance can’t write to the vault folder or its Threadsift folder. Check the permissions and try again.",
  folderInvalid: "Enter an absolute path inside the container without . or .. segments.",
  folderUnavailable: "A folder destination is only available when Threadsift runs in a container.",
  vaultBusy:
    "The vault mirror is finishing a write. Wait a moment before saving or removing settings.",
  repositoryLabel: "Repository",
  repositoryHelp: "Enter the GitHub repository for your vault as owner/repo.",
  branchLabel: "Branch",
  branchHelp: "Enter an existing branch in that repository, such as main.",
  tokenLabel: "Vault repository token",
  tokenHelp:
    "Use a fine-grained GitHub token limited to this repository, with Contents read and write permission. Threadsift keeps it sealed on this instance and never shows it again.",
  save: "Save",
  saving: "Saving…",
  verify: "Verify",
  verifying: "Verifying…",
  remove: "Remove",
  removing: "Removing…",
  saved:
    "Settings saved. Threadsift starts copying the library into the vault. Later changes follow as they happen.",
  removed: "Vault mirror settings removed.",
  verified:
    "The token reached the repository and branch. Verify doesn’t test write permission or write files.",
  missing: "No vault mirror is set up on this instance.",
  configured: "A token is saved on this instance.",
  unreadable:
    "This instance can’t open the saved token. Save a new one or remove the vault mirror.",
  loadFailed: "Couldn’t load the Obsidian settings. Reload the page.",
  saveFailed:
    "Couldn’t confirm whether the vault mirror settings were saved. Reload the page to check, or try again.",
  verifyFailed: "Couldn’t verify the vault mirror settings. Try again.",
  removeFailed:
    "Couldn’t confirm whether the vault mirror settings were removed. Reload the page to check, or try again.",
  invalidRepository: "Enter the repository as owner/repo.",
  invalidBranch: "Enter a valid Git branch name.",
  invalidToken: "Enter a valid GitHub token.",
  wrongToken: "GitHub rejected the token. Check it and try again.",
  notFound:
    "GitHub couldn’t find that repository or branch with this token. Check the repository, branch and token access.",
  permission:
    "GitHub refused access to the repository or branch. Check that the token has Contents read and write permission and that branch protection allows pushes.",
  rateLimited: "GitHub is limiting requests. Wait a few minutes and try again.",
  unreachable: "Couldn’t reach GitHub. Check the connection and try again.",
  githubError: "GitHub returned an error. Try again.",
  timeout: "GitHub timed out. Try again.",
} as const;
