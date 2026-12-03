# Run Threadsift on your own server

Start a container Instance with the [README's container instructions](../../README.md#try-it-on-your-machine), or deploy a Worker with the [Cloudflare button](#deploy-with-the-cloudflare-button) or [the CLI](#deploy-on-cloudflare-with-the-cli).

## Contents

- [Pick an image tag](#pick-an-image-tag)
- [Keep the secret key](#keep-the-secret-key)
- [Clear a password or setup lock](#clear-a-password-or-setup-lock)
- [Reach it from other devices](#reach-it-from-other-devices)
- [Let another person through Cloudflare Access](#let-another-person-through-cloudflare-access)
- [Mount an Obsidian vault](#mount-an-obsidian-vault)
- [Deploy with the Cloudflare button](#deploy-with-the-cloudflare-button)
- [Deploy on Cloudflare with the CLI](#deploy-on-cloudflare-with-the-cli)
- [Update a Cloudflare copy](#update-a-cloudflare-copy)

## Pick an image tag

The image is published at `ghcr.io/kyanitehq/threadsift`. The `main` and `sha-<commit sha>` tags are `amd64` only. A release's tags are `amd64` and `arm64`.

- `latest` is the newest stable release.
- `1` follows the newest stable release of major version 1, and `1.4` the newest patch release of 1.4, which holds fixes only.
- `1.4.2` is one release and never moves. A release candidate, such as `1.5.0-rc.1`, gets only a tag like this and moves no other tag.
- `main` is the latest build that started and answered.
- `sha-<commit sha>` is one build and never moves.

The [package page](https://github.com/KyaniteHQ/threadsift/pkgs/container/threadsift) lists the tags. A commit with no tag there has no image.

## Keep the secret key

`THREADSIFT_SECRET_KEY` in `~/threadsift.env` is 32 random bytes written as 64 hex characters. The app encrypts the secrets you save in Settings with it: a Provider's API key, the GitHub token, the Grok Bot key, the Vault mirror's token and the Reddit session. The app also encrypts the X API Bearer token with the key. Settings has no field for that token, and `PUT /api/settings/x-api` saves it. Without the key, Settings cannot save an API key.

Back up the file, and pass it with `--env-file` on every run.

When `THREADSIFT_SECRET_KEY` changes or is lost, the app cannot read the keys it saved before. You can recover in two ways:

- Put the original key back. The keys saved under it become readable again.
- With a valid key set, save each key again in Settings. Save the X API Bearer token again with `PUT /api/settings/x-api`. Each new save replaces the unreadable key. A key saved under a replacement opens only with that replacement, so after you put the original key back, enter those keys again.

On Cloudflare, the key is the Worker secret `THREADSIFT_SECRET_KEY`. To put the original key back, run `npx wrangler secret put THREADSIFT_SECRET_KEY --name <your Worker>` and enter the original value at the prompt. You can also open your Worker in the Cloudflare dashboard, choose **Settings**, then **Variables and Secrets**, set the secret `THREADSIFT_SECRET_KEY` to the original value, and choose **Deploy** ([Cloudflare's secrets page](https://developers.cloudflare.com/workers/configuration/secrets/)).

## Clear a password or setup lock

Clear only the row for the action you need. Use `setup` for first-run setup, `reset` for a password reset, or `login` for sign-in and the signed-in owner's password change.

For a container, open the data volume's existing database with SQLite on the host. Set `db` to the mounted database's path (inside the image it is `/data/threadsift.db`). This example clears the sign-in lock and prints the kind it cleared.

```sh
sqlite3 -ifexists "$db" "DELETE FROM throttles WHERE kind = 'login' RETURNING kind;"
```

For Cloudflare, run Wrangler with the Instance's configuration and its D1 binding. Use `--remote` for the deployed Instance or `--local` for a local development database.

```sh
pnpm exec wrangler d1 execute DB --remote --command "DELETE FROM throttles WHERE kind = 'login' RETURNING kind;"
```

## Reach it from other devices

The app listens on plain HTTP, and the README's `podman run` command publishes port 8080 on `127.0.0.1` only. To reach it from other devices, put your own reverse proxy or tunnel in front of it, and let that give it HTTPS. Set the proxy's upstream idle timeout below 65 seconds, because the app closes an idle connection after 66. The data stays in the `threadsift-data` volume.

Add the external address to `~/threadsift.env` as one more line, `THREADSIFT_PUBLIC_ORIGIN=https://<your host>`, with no path and no trailing slash, then recreate the container. Without it, the app refuses MCP requests that come through the public host, and OpenRouter's Connect button does not work. With the line set, your proxy must pass the original `Host` header unchanged, because the app compares it with the public host for MCP requests and for OpenRouter's Connect. The app refuses an MCP request whose host is not the public host, including `localhost`. An MCP client that sends `Origin` must send the public origin. Open Settings at the public address before you press **Connect**, because Connect starts only from a page at that address. If the value is not one origin, the container exits at start. An origin is an `https://` address with no path, or an `http://` address on `localhost`, `127.0.0.1` or `[::1]`. Every later run that passes `--env-file` keeps the line.

## Let another person through Cloudflare Access

Follow these steps after you set the owner password, when a Cloudflare Access application guards your host and an Allow policy on that application lists email addresses. Cloudflare Access decides who reaches the app. The app keeps one owner, so a person you add reaches the sign-in screen, and only the owner password opens the library from there. Anyone who reaches the sign-in screen can lock sign-in for up to an hour by entering wrong passwords. [Clear a password or setup lock](#clear-a-password-or-setup-lock) says how to clear the lock.

The commands call the Cloudflare API with your account's [Global API key](https://developers.cloudflare.com/fundamentals/api/get-started/keys/), which can change everything in the account, and they need `curl` and `jq`. Run every command in one shell, from one folder. The commands use these endpoints: [List zones](https://developers.cloudflare.com/api/resources/zones/methods/list/), [List Access applications](https://developers.cloudflare.com/api/resources/zero_trust/subresources/access/subresources/applications/methods/list/), [Get an Access application](https://developers.cloudflare.com/api/resources/zero_trust/subresources/access/subresources/applications/methods/get/), [Get an application policy](https://developers.cloudflare.com/api/resources/zero_trust/subresources/access/subresources/applications/subresources/policies/methods/get/), [Update an application policy](https://developers.cloudflare.com/api/resources/zero_trust/subresources/access/subresources/applications/subresources/policies/methods/update/), [List identity providers](https://developers.cloudflare.com/api/resources/zero_trust/subresources/identity_providers/methods/list/) and [Add an identity provider](https://developers.cloudflare.com/api/resources/zero_trust/subresources/identity_providers/methods/create/).

1. Create a file named `cf.headers` with three lines: `X-Auth-Email: <your Cloudflare login email>`, `X-Auth-Key: <your Global API key>` and `Content-Type: application/json`. The key then never appears in a command.
2. Make the file readable only by you:

   ```sh
   chmod 600 cf.headers
   ```

3. Set the placeholders. `<your zone>` is the domain that Cloudflare manages for your host, such as `example.com`.

   ```sh
   ZONE='<your zone>' HOST='<your host>' EMAIL='<their email address>'
   API=https://api.cloudflare.com/client/v4
   ```

4. Find the IDs of the account, the Cloudflare Access application and its Allow policy:

   ```sh
   ACCOUNT=$(curl -sS -H @cf.headers "$API/zones?name=$ZONE" | jq -r '.result[0].account.id')
   APP=$(curl -sS -H @cf.headers "$API/accounts/$ACCOUNT/access/apps?per_page=100" | jq -r --arg host "$HOST" '.result[] | select(.domain == $host or (.self_hosted_domains // [] | index($host))) | .id')
   POLICY=$(curl -sS -H @cf.headers "$API/accounts/$ACCOUNT/access/apps/$APP" | jq -r '.result.policies[] | select(.decision == "allow") | .id')
   URL="$API/accounts/$ACCOUNT/access/apps/$APP/policies/$POLICY"
   ```

5. Check the IDs. The first command prints `ok` when each ID is one value. The second prints `false` when the policy belongs to this application only. If you see anything else, stop: these steps cover one application with one Allow policy of its own, and a reusable policy changes every application that uses it.

   ```sh
   [ "$(printf '%s\n' "$ACCOUNT" "$APP" "$POLICY" | grep -cxE '[0-9a-f-]{32,36}')" = 3 ] && echo ok || echo stop
   curl -sS -H @cf.headers "$URL" | jq '.result.reusable'
   ```

6. List the login methods of the account, and the ones the application accepts:

   ```sh
   curl -sS -H @cf.headers "$API/accounts/$ACCOUNT/access/identity_providers" | jq -c '.result[] | {id, type, restrict_to_account_members: .config.restrict_to_account_members}'
   curl -sS -H @cf.headers "$API/accounts/$ACCOUNT/access/apps/$APP" | jq -c '.result.allowed_idps'
   ```

   These steps expect `[]` from the second command, which means the application accepts every login method in the account. The `cloudflare` method signs in with a Cloudflare account. While `restrict_to_account_members` is `true`, only members of your Cloudflare account can use it ([Cloudflare login method](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/cloudflare/)). If the list has a `onetimepin` entry, go to step 8.
7. Add the one-time PIN method, so the person can sign in with a code that Cloudflare Access emails to them. Cloudflare Access sends the code only to an address that a policy allows ([One-time PIN login](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/)). The method belongs to the whole account, so every application that accepts all login methods offers it too. Expect `"success":true`.

   ```sh
   jq -n '{name: "One-time PIN login", type: "onetimepin", config: {}}' | curl -sS -X POST -H @cf.headers --data-binary @- "$API/accounts/$ACCOUNT/access/identity_providers" | jq -c '{success, errors}'
   ```

8. Save the policy before you change it:

   ```sh
   curl -sS -H @cf.headers "$URL" > policy-before.json
   ```

9. Add the address. A PUT replaces the whole policy, so the command reads the policy again, changes only `include`, and leaves out the fields that Cloudflare sets itself. A second run still leaves one entry for the address. Expect `"success":true`.

   ```sh
   curl -sS -H @cf.headers "$URL" | jq --arg email "$EMAIL" '.result | .include = (.include - [{email: {email: $email}}] + [{email: {email: $email}}]) | del(.id, .uid, .created_at, .updated_at, .reusable)' | curl -sS -X PUT -H @cf.headers --data-binary @- "$URL" | jq -c '{success, errors}'
   ```

10. Compare the policy with the saved copy. The step is done when the diff shows only the new `include` entry and `updated_at`.

    ```sh
    diff <(jq -S .result policy-before.json) <(curl -sS -H @cf.headers "$URL" | jq -S .result)
    ```

The person opens `https://<your host>`, enters the address, selects **Send login code**, and enters the code from the email.

### Remove an address

Run steps 3, 4, 5 and 8. Then run this command, which keeps the other entries. Expect `"success":true`.

```sh
curl -sS -H @cf.headers "$URL" | jq --arg email "$EMAIL" '.result | .include = (.include - [{email: {email: $email}}]) | del(.id, .uid, .created_at, .updated_at, .reusable)' | curl -sS -X PUT -H @cf.headers --data-binary @- "$URL" | jq -c '{success, errors}'
```

Run step 10. The step is done when the diff shows only the removed entry and `updated_at`.

Another Include rule of the policy, such as an email domain or a group, can still let the person in. A person who has already signed in keeps access until the session ends. To end it at once, revoke that person's session under **Team & Resources** > **Users** in Zero Trust. **Revoke existing tokens** on the application ends every session, yours included ([Session management](https://developers.cloudflare.com/cloudflare-one/identity/users/session-management/)).

### Undo a change

Send the saved copy back. Expect `"success":true`.

```sh
jq '.result | del(.id, .uid, .created_at, .updated_at, .reusable)' policy-before.json | curl -sS -X PUT -H @cf.headers --data-binary @- "$URL" | jq -c '{success, errors}'
```

Run step 10. The step is done when the diff shows only `updated_at`.

## Mount an Obsidian vault

Add a second mount to the [container command](../../README.md#try-it-on-your-machine). Keep the existing `threadsift-data` volume for `/data`. Replace `/absolute/path/to/your/vault` with the existing vault on the host.

```sh
--userns=keep-id:uid=1000,gid=1000 --volume threadsift-data:/data:U --volume /absolute/path/to/your/vault:/vault
```

Use these options with rootless Podman. The user namespace maps your host user to the image's `node` user (UID and GID 1000), so the container can write files you own. The first `--volume` option replaces the README's `/data` mount, and its `:U` suffix lets Podman adjust ownership in the data volume for the new mapping. Keep `:U` off the vault mount. On SELinux, append `:z` to the vault mount to relabel it with a shared label, or `:Z` if this container alone should have access. With Docker, keep the original data mount, omit the Podman user namespace option, and grant write access to the host UID and GID that map to the container's `node` user.

Open **Settings**, then the **Obsidian** section. Choose **Folder** and enter `/vault`. Use **Verify** to check write access, then **Save**. Keep the vault on a filesystem that supports hard links. If the vault is a checkout of the GitHub mirror, move the existing `Threadsift/` files out of the way before switching. Settings names a file that blocks a note, and moving it lets the next retry write the note. If a sync tool moves files between machines, exclude the `.written` directory under `Threadsift/` from sync, so the container keeps its local ownership records.

## Deploy with the Cloudflare button

Use a GitHub account, `openssl`, and a Cloudflare account on the Workers Paid plan with R2 turned on.

1. Open [Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/kyanitehq/threadsift/tree/release) and choose your GitHub account.
2. Choose a project name and names for the D1 database, R2 bucket and Queue. Use names that are new to your account.
3. Select **Create private Git repository**.
4. Run `openssl rand -hex 32` and paste the result into `THREADSIFT_SECRET_KEY`. Keep a private backup of the key for the lifetime of the Instance.
5. Run `openssl rand -hex 16` and paste the result into `SETUP_CODE`.
6. Keep the build command `pnpm run build` and the deploy command `pnpm run deploy`. Choose **Deploy**. When the deploy succeeds, open the Worker URL. Enter the code on the setup page and choose an owner password.
7. [Set up updates](#update-a-cloudflare-copy).

### Fix an expired GitHub authorization

If the form says "Your GitHub authorization has expired", uninstall **Cloudflare Workers and Pages** in GitHub's **Installed GitHub Apps** settings. Return to the deploy form and choose **New GitHub connection**. Under **Repository access**, choose **All repositories**, then **Install & Authorize**. If other Workers use the same installation, restore the app's access to their repositories and check their Build settings afterwards ([GitHub's installed app settings](https://docs.github.com/en/apps/using-github-apps/reviewing-and-modifying-installed-github-apps)).

Revoking and granting authorization again does not fix it, and neither does giving the existing installation access to all repositories (checked on 2026-11-19, [live run](../architecture/cloudflare-deploy-button.md#live-run-on-2026-11-19)).

## Deploy on Cloudflare with the CLI

Use a Cloudflare account on the Workers Paid plan, Node 26 or later, pnpm, and `openssl`.

1. Clone the repository and install its dependencies, including Wrangler.

   ```sh
   git clone https://github.com/KyaniteHQ/threadsift.git
   cd threadsift
   pnpm install --frozen-lockfile
   ```

2. Sign in to the Cloudflare account where you want to run Threadsift.

   ```sh
   pnpm exec wrangler login
   ```

3. Turn on R2 in that account. The deploy command builds the web app and checks the Worker bundle locally. It then creates the D1 database if needed, applies pending migrations, and deploys the Worker. Wrangler provisions the R2 bucket and Queue during deployment.
4. Create the secrets file outside the checkout. This command stops if the file already exists.

   ```sh
   (set -Ceu; umask 077
     key=$(openssl rand -hex 32)
     code=$(openssl rand -hex 16)
     printf '{"THREADSIFT_SECRET_KEY":"%s","SETUP_CODE":"%s"}\n' "$key" "$code" > "$HOME/threadsift-secrets.json"
     chmod 600 "$HOME/threadsift-secrets.json"
   )
   ```

5. Deploy from the checkout.

   ```sh
   pnpm run deploy --secrets-file "$HOME/threadsift-secrets.json"
   ```

6. Open the Worker URL that Wrangler prints. Enter the `SETUP_CODE` from your secrets file and choose an owner password. Back up the file, so the Instance can still read its saved keys after a redeploy.

The [Cloudflare deploy button notes](../architecture/cloudflare-deploy-button.md) explain the secrets and how the command deploys the Worker.

## Update a Cloudflare copy

1. Turn off preview builds in Cloudflare. With them on, each update pull request runs `npx wrangler preview`, and that build failed in the [live run](../architecture/cloudflare-deploy-button.md#live-run-on-2026-11-19). Cloudflare requires a `previews` block for a preview, and the copy has none. A preview of this Worker cannot run its Queue consumer or its cron schedule, because they do not target Previews ([Preview configuration](https://developers.cloudflare.com/workers/previews/configuration/)).

   Open your Worker's **Settings**, then **Build**, then **Branch control**. Turn off **Builds for non-production branches** (also labeled **Enable Preview Builds**). Confirm that the production branch matches your copy's default branch, which can be `master` ([Cloudflare branch build settings](https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/)).
2. Enable Actions and Issues in your GitHub copy. Create a fine-grained personal access token scoped to that repository. Give it read and write access to **Contents**, **Pull requests**, and **Workflows**, and read access to **Metadata**. Save it as a repository Actions secret named `UPDATE_TOKEN`. See how to [create a fine-grained token](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens#creating-a-fine-grained-personal-access-token) and [add a repository Actions secret](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets#creating-secrets-for-a-repository).
3. If the copy has no update workflow, copy [the update workflow from the `release` branch](https://github.com/kyanitehq/threadsift/blob/release/.github/workflows/update-from-upstream.yml). Commit the file at the same path, `.github/workflows/update-from-upstream.yml`, on your copy's default branch. The button's copy can have no workflow files.

The **Update from upstream** workflow runs weekly. To check sooner, select it in Actions and choose **Run workflow**. In a public repository, GitHub disables scheduled runs after 60 days without repository activity, and **Enable workflow** resumes them. Before you merge an update, review any local edits it would remove and provision any new bindings the pull request lists. Workers Builds deploys the merge.
