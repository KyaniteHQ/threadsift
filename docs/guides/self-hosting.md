# Run Threadsift on your own server

Start a container Instance with the [README's container instructions](../../README.md#try-it-on-your-machine), or deploy a Worker [with the Cloudflare button](#deploy-with-the-cloudflare-button) or [from a checkout](#deploy-on-cloudflare-from-a-checkout). A coding agent can install Threadsift with you, or remove it: it follows [Install Threadsift for someone](install-with-an-agent.md).

## Pick an image tag

The image is published at `ghcr.io/kyanitehq/threadsift`.

- `latest` follows the newest stable release, `1` the newest stable release of major version 1, and `1.4` the newest patch release of 1.4.
- A release tag such as `1.4.2`, and a `sha-<commit sha>` tag, never move. A release candidate, such as `1.5.0-rc.1`, gets only its own tag.
- `main` is the latest build that started and answered.

The `main` and `sha-` tags are `amd64` only. A release's tags are `amd64` and `arm64`. The [package page](https://github.com/KyaniteHQ/threadsift/pkgs/container/threadsift) lists the tags. A commit with no tag there has no image.

## Keep the secret key

`THREADSIFT_SECRET_KEY` in `~/threadsift.env` encrypts the secrets you save in Settings, the X API Bearer token included. Without the key, Settings cannot save them. Back up the file, and pass it with `--env-file` on every run.

When `THREADSIFT_SECRET_KEY` changes or is lost, the app cannot read the secrets it saved before. You can recover in two ways:

- Put the original key back. The secrets saved under it become readable again.
- Set a new key of 32 random bytes written as 64 hex characters, such as the output of `openssl rand -hex 32`, and back it up. Then save each secret again in Settings. Each new save replaces the unreadable one. A secret saved under a replacement key opens only with that key, so after you put the original key back, enter those secrets again.

On Cloudflare, the key is the Worker secret `THREADSIFT_SECRET_KEY`. To put the original key back, run `npx cf workers secrets update THREADSIFT_SECRET_KEY --worker <your Worker> --type secret_text` and enter the original value at the prompt. You can also open your Worker in the Cloudflare dashboard, choose **Settings**, find the secret `THREADSIFT_SECRET_KEY` under **Runtime variables and secrets**, set it to the original value, and deploy ([Cloudflare's secrets page](https://developers.cloudflare.com/workers/configuration/secrets/)).

## Use long operator codes

When set, `SETUP_CODE` and `OWNER_RESET_CODE` must each be at least 32 characters long ([`setup-code.ts`](../../src/core/contract/setup-code.ts) owns the number). The container refuses to start with a shorter code, and a Worker does not use it.

## Reset a lost owner key

Choose **Reset owner key** on the sign-in screen. The screen shows the steps for your install. Save the new key, tick **This key is saved**, then choose **Activate key and open library** to activate it. This signs out other browsers and removes every passkey from the Instance. The old passkeys stay on your device or in your password manager, where you can delete them. Agent tokens keep working unless you check **Also revoke every agent token**.

- **Container with `THREADSIFT_RESET_CODE_IN_LOG=true`.** Choose **Write reset code to log**, open the container in your container tool, choose **Logs**, and copy the code from the line that starts with `Owner reset code:` and ends with the time the screen names, or run `podman logs threadsift` in a terminal. A code works once, until the time in its line, and any unused code in the log that has not expired works. Activate the new key before the time left on the screen runs out. When the screen says that the key was not activated, choose **Write a new reset code**. The README's quick start sets the variable. Remove it when people who must not run the Instance can read the container's log, such as a log shipper or a shared dashboard, because anyone who reads the log and opens the sign-in page can then reset the key. The reset screen then shows the next path.
- **Container without it.** The screen shows an `OWNER_RESET_CODE=<code>` line with a code that your browser made. Add the line to `~/threadsift.env`, recreate the container, and choose **Reset owner key**. Afterwards delete the line and recreate the container. Settings reminds you until you do.
- **Cloudflare.** The screen shows a code that your browser made and the dashboard steps: open **Workers & Pages** under **Compute**, select the Worker, choose **Settings**, and under **Runtime variables and secrets** choose **Add variable**. Enter `OWNER_RESET_CODE` as the **Key**, paste the code as the **Value**, check **Secret**, and choose **Add 1 variable and deploy**. The screen waits for the Worker to pick the secret up, and waits again when the key's activation is refused in the same way. Afterwards delete the secret: choose **Delete** next to `OWNER_RESET_CODE`, then **Delete & Deploy**. Settings reminds you until you do.

On either configured path, if `OWNER_RESET_CODE` already holds a code that is long enough, for example the output of `openssl rand -base64 24`, choose **Use a code you already set** on the reset screen and enter that code.

## Reach it from other devices

The app listens on plain HTTP, and the README's `podman run` command publishes port 8080 on `127.0.0.1` only. To reach it from other devices, put your own reverse proxy or tunnel in front of it, and let that give it HTTPS. Set the proxy's upstream idle timeout below 65 seconds, because the app closes an idle connection after 66. Let it accept request bodies of 32 MiB, because a Restore uploads the Export in parts of that size. nginx allows 1 MiB until you set `client_max_body_size 32m;`. The data stays in the `threadsift-data` volume.

On another device a browser keeps your sign-in only at an `https` address. On the computer itself most browsers also keep it at `http://127.0.0.1:8080` and `http://localhost:8080`. One built on WebKit, such as Safari, can refuse it there. When the sign-in page comes back after an accepted sign-in, it says so: open the `https` address, use another browser on that computer, or [give that computer an `https` address of its own](#use-an-https-address-on-the-same-computer).

Add the external address to `~/threadsift.env` as one more line, `THREADSIFT_PUBLIC_ORIGIN=https://<your host>`, with no path and no trailing slash, then recreate the container. The Bot setup page needs it. Your proxy must pass the original `Host` header unchanged, because the app compares it with the public host. If the value is not one origin, the container exits at start and says why.

A passkey works only at the address where you added it, and only at an `https` address with a name, or at `localhost`. With `THREADSIFT_PUBLIC_ORIGIN` set, passkeys work only there. After you move to another address, sign in with the owner key, add a new passkey and remove the old ones. Without that variable, someone who takes over the old name could still use an answer that your passkey gives there.

A variable that Threadsift reads and that is set to the empty string counts as unset, so its default applies.

## Use an https address on the same computer

[Caddy](https://caddyserver.com/docs/install) can give a container Instance an `https` address that only the computer itself reaches. Install Caddy there first.

1. Create Caddy's configuration:

   ```sh
   cat > "$HOME/threadsift.caddyfile" <<'EOF'
   {
     auto_https disable_redirects
   }
   https://localhost:8443 {
     bind 127.0.0.1
     reverse_proxy 127.0.0.1:8080 {
       transport http {
         keepalive 60s
       }
     }
   }
   EOF
   ```

2. Start Caddy, and leave the terminal open:

   ```sh
   caddy run --config "$HOME/threadsift.caddyfile"
   ```

   The first time, Caddy makes its own certificate authority and adds it to the certificates that the computer trusts. It can ask for your password for that.

3. Open https://localhost:8443 and sign in with the owner key.

To undo it, run `caddy untrust` in a second terminal while Caddy still runs. Then stop Caddy with Ctrl+C and delete `~/threadsift.caddyfile`.

## Let another person through Cloudflare Access

Follow these steps after you set up the owner, when a Cloudflare Access application guards your host and an Allow policy on that application lists email addresses. Cloudflare Access decides who reaches the app. A person you add reaches the sign-in screen. Opening the library still requires the owner key or one of your passkeys.

Access guards only the host you put it on, and a Worker also answers on its `workers.dev` address. The Worker configuration turns Version URLs off (`previewUrls` is `false`). In the Cloudflare dashboard, open the Worker, then Settings, then Variables and Secrets, and add a plain-text variable named `THREADSIFT_PUBLIC_ORIGIN` whose value is the `https://` origin of your host. The Worker then answers 403 to the API, `/share` and page addresses that name no file, when the request's `Host` is any other name, `workers.dev` included. The static files of the web app are served before the Worker runs, so they still load on every host. Without that variable the `workers.dev` address still reaches the whole app, and Access does not guard it. A proxy in front of the Worker must pass the original `Host` header unchanged.

The commands call the Cloudflare API with your account's [Global API key](https://developers.cloudflare.com/fundamentals/api/get-started/keys/), which can change everything in the account, and they need `curl` and `jq`. Run every command in one shell, from one folder.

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

Another Include rule of the policy, such as an email domain or a group, can still let the person in. A person who has already signed in keeps access until the session ends. To end it at once, revoke that person's session under **Team & Resources**, then **Users** in Zero Trust. **Revoke existing tokens** on the application ends every session, yours included ([Session management](https://developers.cloudflare.com/cloudflare-one/identity/users/session-management/)).

### Undo a change

Send the saved copy back. Expect `"success":true`.

```sh
jq '.result | del(.id, .uid, .created_at, .updated_at, .reusable)' policy-before.json | curl -sS -X PUT -H @cf.headers --data-binary @- "$URL" | jq -c '{success, errors}'
```

Run step 10. The step is done when the diff shows only `updated_at`.

## Keep a daily copy in a bucket

Threadsift can put an Export of the whole library, pictures included, in a bucket of your own once a day. The steps use Cloudflare R2 as the example. Another service must speak the S3 protocol, take the bucket name in the path after an address that has no path of its own, accept AWS signature version 4 for the region `us-east-1`, and accept an upload whose content is not signed. Threadsift keeps at least the newest 7 good copies. An older one goes once it is more than a week old, but after the library lost half of its Items or more, the fullest copy stays until it is 30 days old. An empty library is not copied, so the newest 7 copies from before stay. An update that changes the database starts a new copy at once.

1. Create a private bucket for these copies only, in another place than the Instance if you can. The zips are not encrypted, and they hold your whole library, but no saved secret, owner key or agent token.
2. Create an access key that can read, write, delete and list objects in that bucket and nothing else. Without the right to list, some services answer "forbidden" for an object that does not exist yet, and the copy fails. Where rights have S3 names, also give `s3:AbortMultipartUpload`. Without it a copy goes up in one request.
3. Give the Instance these four values:

   | Name | Value |
   |---|---|
   | `THREADSIFT_BACKUP_ENDPOINT` | The address of the service without the bucket and without a path, such as `https://<account id>.r2.cloudflarestorage.com`. It must start with `https://`, except on the machine itself |
   | `THREADSIFT_BACKUP_BUCKET` | The name of the bucket |
   | `THREADSIFT_BACKUP_ACCESS_KEY_ID` | The ID of the access key |
   | `THREADSIFT_BACKUP_SECRET_ACCESS_KEY` | Its secret |

   - **Container.** Add them to `~/threadsift.env`, one `NAME=value` on each line, and recreate the container.
   - **Cloudflare.** Open your Worker's **Settings**, then **Runtime variables and secrets**, add each one as a **Secret** and deploy. From a checkout you can instead run `pnpm exec cf workers secrets update <name> --worker <your Worker> --type secret_text` for each and enter the value at the prompt.
4. Open **Settings**, then **Backup**. The first copy starts within a minute, or as soon as the library holds an Item or a Waiting link. **Daily copy** then shows when the last good copy was made and how big it is.

Settings says so when a copy fails or when there has been no good copy for some days. After a failure Threadsift tries again by itself, and the good copies stay.

A zip of more than 5 MiB goes up in parts, over as many minutes or hours as it needs, and a restart in between does not start it again. The line must send at least 10 KB a second. If the bucket or the key does not take parts, the zip goes up in one request instead, which must end within 9 minutes and which most services limit to 5 GB.

Cloudflare R2 removes an unfinished upload after 7 days. A copy that needs longer, such as 20 GB at 30 KB a second, succeeds only when you raise that limit in the bucket's lifecycle rules. On another service, add a lifecycle rule that aborts unfinished uploads after 7 days, or later for a library that needs longer. Leave a day or more for repeated tries. Threadsift aborts its own, but not one that was under way when you changed the bucket or removed the four values.

**Bring a copy back.** Download the zip from the bucket and upload it under **Settings**, **Backup**, **Restore** of an Instance with an empty library. Use the build that made the copy. An update cannot convert a database from before `0000_baseline.sql`. Keep that Instance on its original build and use a separate data volume or a new Worker name for a fresh install. After a separate conversion, make a new Export and check that it restores before you discard the old copy. A new Instance of the current release can have the four values before the Restore, because it copies nothing while its library is empty. Give an Instance of an earlier build the four values only after the Restore. It copies its empty library within a minute, and the newest zip in the bucket is then an empty one: take the zip that was made before that Instance started.

**After a move.** When you change the bucket, or restore into a new Instance, Threadsift does not touch the copies it made before. Delete nothing of the old ones until Settings shows a good copy that the new place made after the Restore had finished. Then delete them yourself.

**Deleted X posts.** The Daily check removes a deleted X post from the library, and the copies that still hold it go as newer ones arrive, usually within a week. After the library lost half of its Items or more, the fullest copy stays until it is 30 days old. While copying or deleting fails, or while the library is empty, the newest 7 stay until newer ones have replaced them. To remove a post from the bucket sooner, delete those zips there yourself.

## Deploy with the Cloudflare button

Follow the [README's Cloudflare steps](../../README.md#deploy-on-cloudflare), then [set up updates](#update-an-instance-on-cloudflare).

The first deploy creates a D1 database with the name of the Worker, an R2 bucket with that name and `-files`, and a Queue with that name and `-jobs`. It uses one that already exists. The Worker applies the database migrations itself.

If you kept the deploy command without `--force`, an update after a change in the dashboard stops with "Aborting the upload operation because of conflicts", and the old version keeps running. Open your Worker's **Settings**, then **Build**, set the deploy command to `npx cf deploy --prebuilt --force`, and retry the build. The deploy keeps the variables and secrets you set in the dashboard.

### Fix an expired GitHub authorization

If the form says "Your GitHub authorization has expired", uninstall **Cloudflare Workers and Pages** in GitHub's **Installed GitHub Apps** settings. Return to the deploy form and choose **New GitHub connection**. Under **Repository access**, choose **All repositories**, then **Install & Authorize**. If other Workers use the same installation, restore the app's access to their repositories and check their Build settings afterwards ([GitHub's installed app settings](https://docs.github.com/en/apps/using-github-apps/reviewing-and-modifying-installed-github-apps)).

Revoking and granting authorization again does not fix it, and neither does giving the existing installation access to all repositories (checked on 2026-11-19).

## Deploy on Cloudflare from a checkout

Use a Cloudflare account on the Workers Paid plan with R2 turned on, Node 26 or later, pnpm, and `openssl`.

1. Clone the repository and install its dependencies, including the `cf` command.

   ```sh
   git clone https://github.com/KyaniteHQ/threadsift.git
   cd threadsift
   pnpm install --frozen-lockfile
   ```

2. Sign in to the Cloudflare account where you want to run Threadsift.

   ```sh
   pnpm exec cf auth login
   ```

3. Deploy. The command creates the Worker `threadsift`, the D1 database `threadsift`, the R2 bucket `threadsift-files` and the Queue `threadsift-jobs`. It uses a resource with that name if your account has one. When a deploy fails halfway, run it again. If the deploy says that the account has no `workers.dev` subdomain, open **Workers & Pages** in the Cloudflare dashboard once, which creates it, and run the command again.

   ```sh
   pnpm run deploy
   ```

4. Create the two secrets in a file outside the checkout. This command stops if the file already exists. Back up the file, because the key opens the keys you save in Settings.

   ```sh
   (set -Ceu; umask 077
     printf 'THREADSIFT_SECRET_KEY=%s\nSETUP_CODE=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 16)" > "$HOME/threadsift-secrets.env"
   )
   ```

5. Give the secrets to the Worker.

   ```sh
   for name in THREADSIFT_SECRET_KEY SETUP_CODE; do
     sed -n "s/^$name=//p" "$HOME/threadsift-secrets.env" | tr -d '\n' | pnpm exec cf workers secrets update "$name" --worker threadsift --type secret_text
   done
   ```

6. Open the Worker URL that the deploy printed. Enter the `SETUP_CODE` from your file, save the owner key, tick **This key is saved** and choose **Continue** to activate it.
7. [Connect Grok Bot](providers.md#connect-grok-bot), the only Provider on Cloudflare. Without it Threadsift saves links but writes no Digests.

## Update an Instance on Cloudflare

To update an Instance that you deployed from a checkout, run `git pull`, `pnpm install --frozen-lockfile` and `pnpm run deploy`. If your Worker is not called `threadsift`, save its name once in a file `.env` in the checkout, as the line `CLOUDFLARE_CI_OVERRIDE_WORKER_NAME=<your Worker>`. `cf` reads that file on every deploy. Without the name you get a second, empty Worker.

A deploy looks for a database with the name of the Worker and a bucket with that name and `-files`. **If yours have other names, name them on every deploy, or the Worker starts with an empty library**: put `THREADSIFT_DATABASE=<name>` and `THREADSIFT_BUCKET=<name>` in front of `pnpm run deploy`. These two do not work in `.env`, because `cf` reads only its own variables from it. The old resources stay in your account, so a deploy with the right names brings the library back.

An Instance that Cloudflare builds from your own GitHub copy updates through a pull request in that copy:

1. Turn off preview builds in Cloudflare. With them on, Cloudflare builds a preview for each update pull request, and a preview of this Instance cannot run its Queue consumer or its cron schedule ([Preview configuration](https://developers.cloudflare.com/workers/previews/configuration/)).

   Open your Instance's **Settings** in Cloudflare, then **Build**, then **Branch control**. Turn off **Builds for non-production branches** (also labeled **Enable Preview Builds**). Confirm that the production branch matches your GitHub copy's default branch, which can be `master` ([Cloudflare branch build settings](https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/)).
2. Enable Actions and Issues in your GitHub copy. Create a fine-grained personal access token scoped to that repository. Give it read and write access to **Contents**, **Pull requests**, and **Workflows**, and read access to **Metadata**. Save it as a repository Actions secret named `UPDATE_TOKEN`. See how to [create a fine-grained token](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens#creating-a-fine-grained-personal-access-token) and [add a repository Actions secret](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets#creating-secrets-for-a-repository).
3. If your GitHub copy has no update workflow, copy [the update workflow from the `release` branch](https://github.com/kyanitehq/threadsift/blob/release/.github/workflows/update-from-upstream.yml). Commit the file at the same path, `.github/workflows/update-from-upstream.yml`, on your GitHub copy's default branch.

The **Update from upstream** workflow runs weekly. To check sooner, select it in Actions and choose **Run workflow**. In a public repository, GitHub disables scheduled runs after 60 days without repository activity, and **Enable workflow** resumes them. Before you merge an update, review any local edits it would remove. Workers Builds deploys the merge.
