# Install Threadsift for someone

You are a coding agent, and a person asked you to install Threadsift, a reading library they host themselves. Follow one of the two paths below. If they asked you to remove one, go to [Remove an install](#remove-an-install). You are done when their Instance answers, they have opened their library, and they know where their secrets are.

You need a terminal on the person's own computer. In a cloud sandbox, tell them to paste the prompt into an agent that runs on their computer, and stop. The commands are for Bash or Zsh; on Windows, use WSL.

## What stays with the person

- **Secrets stay out of the chat.** The commands below write them to a file that only the person can read. Refer to that file by its path. The person opens it in their own editor or in a separate terminal, because whatever you print or read ends up in the chat history.
- **The person signs in and sets up the owner.** They approve Cloudflare in their browser, enter the setup code, and save the owner key themselves.
- **Ask first** before you start anything that costs money, install a tool, or touch something that already exists on their computer or in their account. When a name is taken, stop and ask, because it can be a library with saved Items.

## 1. Choose where it runs

Tell the person that version 1 is not released yet, then ask which one they want. Say also which AI each one can use: this computer runs Claude Code, Codex or Grok Bot, and on Cloudflare Grok Bot is the only one. The AI runs on their own account and uses up its limits.

| | This computer | Cloudflare |
|---|---|---|
| Cost | Free | The Workers Paid plan, [at least $5 a month](https://developers.cloudflare.com/workers/platform/pricing/) |
| Reach | This computer only, while it is on | Any device |
| Needs | Podman or Docker, `openssl` | Node 26 or later, pnpm 12, `git`, `openssl`, and R2 turned on |

If they want Cloudflare without Node and pnpm, or updates through a GitHub copy, walk them through [Deploy on Cloudflare](https://github.com/KyaniteHQ/threadsift/blob/main/README.md#deploy-on-cloudflare) in the README instead. They click through it themselves. Create the secrets file of [step 3 of the Cloudflare path](#on-cloudflare) for them first, so they can copy both values from it.

## 2. Install

### On this computer

Use `podman`. If only Docker is installed, replace `podman` with `docker` in every command.

1. Check that `podman info` works, that port 8080 is free (`curl -sS http://127.0.0.1:8080` must fail to connect), and that nothing is called `threadsift` yet. `podman ps --all --filter name=threadsift` and `podman volume ls --filter name=threadsift` must list nothing, and `~/threadsift.env` must not exist.
2. Create the secrets. The command stops if the file already exists.

   ```sh
   (set -Ceu; umask 077; printf 'THREADSIFT_SECRET_KEY=%s\nSETUP_CODE=%s\nTHREADSIFT_RESET_CODE_IN_LOG=true\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 16)" > "$HOME/threadsift.env")
   ```

3. Start the Instance:

   ```sh
   podman run --detach --restart=always --name threadsift --pull=always --publish 127.0.0.1:8080:8080 --volume threadsift-data:/data --env-file "$HOME/threadsift.env" ghcr.io/kyanitehq/threadsift:main
   ```

The address is `http://127.0.0.1:8080`, and the secrets file is `~/threadsift.env`. Continue with [Check it](#3-check-it).

### On Cloudflare

1. Ask the person to confirm that their account is on the [Workers Paid plan](https://dash.cloudflare.com/?to=/:account/workers/plans) and that [R2 is turned on](https://dash.cloudflare.com/?to=/:account/r2/overview). Both ask for a payment method, so the person does this. Then check `node --version`, `pnpm --version` and `openssl version`.
2. Clone the `release` branch into a new folder, and run every later command in it:

   ```sh
   git clone --branch release https://github.com/KyaniteHQ/threadsift.git "$HOME/threadsift"
   cd "$HOME/threadsift"
   pnpm install --frozen-lockfile
   ```

   If `direnv` says that `.envrc` is blocked, leave it blocked. It sets up a development shell, which an install does not need.
3. Create the secrets, outside the checkout. The command stops if the file already exists.

   ```sh
   (set -Ceu; umask 077; printf 'THREADSIFT_SECRET_KEY=%s\nSETUP_CODE=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 16)" > "$HOME/threadsift-secrets.env")
   ```

4. Run `pnpm exec cf auth whoami`. If it says `"authenticated": false`, ask the person to run this in their own terminal and approve it in the browser:

   ```sh
   cd "$HOME/threadsift" && pnpm exec cf auth login
   ```

   `cf` may suggest `--temporary-account`. Sign in instead, because a temporary account is deleted after 60 minutes unless someone claims it.
5. Run `pnpm exec cf accounts list`. If it lists more than one account, ask which one to use and save it in the checkout. `cf` reads the file `.env` there on every run, so later updates use the same account:

   ```sh
   echo 'CLOUDFLARE_ACCOUNT_ID=<its id>' >> "$HOME/threadsift/.env"
   ```
6. Check that the names are free. The deploy takes over a Worker, database, bucket or Queue that already has the name.

   ```sh
   pnpm exec cf workers get threadsift
   pnpm exec cf d1 list --name threadsift
   pnpm exec cf r2 buckets list --name-contains threadsift
   pnpm exec cf queues list --name threadsift-jobs
   ```

   The names are free when the first command says that the Worker does not exist, and the others succeed and list no database `threadsift`, no bucket `threadsift-files` and no Queue `threadsift-jobs`. Read the names in each list, because `total_count` can also count other buckets. Any other error, such as a missing permission, is not an answer: solve it and run the command again.

   If one is taken, ask whether it is a Threadsift they want to keep. If it is, stop here and [update it](https://github.com/KyaniteHQ/threadsift/blob/main/docs/guides/self-hosting.md#update-an-instance-on-cloudflare) instead. If it is not, agree on another name. It names all four: the Worker and the database `<name>`, the bucket `<name>-files` and the Queue `<name>-jobs`. Check them the same way, then save the name, so that later updates find this Instance instead of making a second, empty one:

   ```sh
   echo 'CLOUDFLARE_CI_OVERRIDE_WORKER_NAME=<name>' >> "$HOME/threadsift/.env"
   ```
7. Run `pnpm run deploy --dry-run`, which uploads nothing. The database, bucket and Queue it lists must have the names you checked. Tell the person these names, the Worker's name and the account. After their yes, deploy:

   ```sh
   env -u THREADSIFT_SECRET_KEY -u SETUP_CODE pnpm run deploy --secrets-file "$HOME/threadsift-secrets.env"
   ```

   When it fails halfway, fix what the error names and run the same command again. If the account has no `workers.dev` subdomain yet, the person registers one in the dashboard under **Workers & Pages**.

The address is the `workers.dev` URL that the deploy prints, and the secrets file is `~/threadsift-secrets.env`.

## 3. Check it

```sh
curl -sS <address>/api/session
```

The Instance is ready when this prints `{"state":"setup","code":"set"}`. A new Instance can need a minute, so try again a few times first.

- **No answer from the container:** read `podman logs threadsift`.
- **`"code":"missing"` on Cloudflare:** the secrets did not arrive. Run step 5 of [Deploy on Cloudflare from a checkout](https://github.com/KyaniteHQ/threadsift/blob/main/docs/guides/self-hosting.md#deploy-on-cloudflare-from-a-checkout) with the same file, then check again.
- **`"state":"signed-out"`:** this Instance already has an owner, so it is not a new one. Stop and tell the person.

## 4. Hand it over

Send the person these steps, with the real address and file path filled in, and the line for their path from the list below them. Then wait until they say that they see their library.

1. Open the address in your browser.
2. Open the secrets file yourself, in your editor or a separate terminal. Copy the value after `SETUP_CODE=` and enter it.
3. Save the owner key that the page shows in your password manager. Tick **This key is saved** and choose **Continue**, then **Start with an empty library**.
4. Copy the `THREADSIFT_SECRET_KEY` line to your password manager too. It opens the keys you save in Settings, and nobody can recover it for you.
5. Paste your first link.
6. To get Digests, set up an AI with the [Provider setup guide](https://github.com/KyaniteHQ/threadsift/blob/main/docs/guides/providers.md). On Cloudflare that is Grok Bot; no other AI works there.

How to keep it running:

- **On this computer:** the container starts again by itself when it stops because of an error. After a restart of the computer, `podman start threadsift` starts it. On Linux, `systemctl --user enable podman-restart.service` and `loginctl enable-linger` do that for you. To update, or after a change in `~/threadsift.env`, run `podman stop threadsift` and `podman rm threadsift`, then the command of step 3 under [On this computer](#on-this-computer) again. Its `--pull=always` fetches the newest image, and the library stays in the volume `threadsift-data`. To reach it from other devices, read [Run Threadsift on your own server](https://github.com/KyaniteHQ/threadsift/blob/main/docs/guides/self-hosting.md#reach-it-from-other-devices).
- **On Cloudflare:** to update, run `git pull`, `pnpm install --frozen-lockfile` and `pnpm run deploy` in `~/threadsift`. Keep the folder: when it has a file `.env`, that file holds the name and the account of this Instance.

## Remove an install

This deletes the library for good. Show the person the exact names you are about to delete, and offer to wait while they save an Export under **Backup** in Settings. Continue only after they say yes to those names.

### From this computer

```sh
podman rm --force threadsift
podman volume rm threadsift-data
```

Then the person deletes `~/threadsift.env`.

### From Cloudflare

Run these in the checkout. Its `.env` may hold another name than `threadsift`, so read it first and use that name in every command. `--force` answers the question that each command asks before it deletes.

1. Find the ID of the database, and the ID of the Queue with its `consumer_id`. Take the entries whose name matches exactly.

   ```sh
   pnpm exec cf d1 list --name threadsift
   pnpm exec cf queues list --name threadsift-jobs
   ```

2. Disconnect the Worker from the Queue, because Cloudflare refuses to delete a Worker that still reads one. Then delete the Worker, so that nothing writes to the rest, and after it the Queue and the database. These commands print nothing when they succeed.

   ```sh
   pnpm exec cf queues consumers delete <consumer ID> --queue-id <Queue ID> --force
   pnpm exec cf workers delete threadsift --force
   pnpm exec cf queues delete <Queue ID> --force
   pnpm exec cf d1 delete <database ID> --force
   ```

3. Empty the bucket, because Cloudflare deletes only an empty one ([Delete buckets](https://developers.cloudflare.com/r2/buckets/delete-buckets/)). Repeat the second command until the job is complete, then delete the bucket:

   ```sh
   pnpm exec cf r2 buckets jobs create threadsift-files --job-type prefixDelete --prefix "" --force
   pnpm exec cf r2 buckets jobs get <job ID> --bucket-name threadsift-files
   pnpm exec cf r2 buckets delete threadsift-files --force
   ```

4. Run the checks of step 6 of [On Cloudflare](#on-cloudflare) again. You are done when all four names are free.

Then the person deletes the checkout and `~/threadsift-secrets.env`. If they use `cf` for nothing else, `pnpm exec cf auth logout`, run before the checkout is gone, signs this computer out. The Workers Paid plan keeps running until they cancel it in the dashboard.
