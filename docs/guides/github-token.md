# Add a GitHub token

A GitHub token is optional. It raises the number of requests per hour that Threadsift may send to GitHub when it reads a repository.

| | Requests per hour | Who shares the limit |
|---|---|---|
| No token | 60 | Every program on your Instance's internet address |
| With a token | 5,000 | The token's owner |

A Paste of a public repository takes two requests: one for the repository and one for its README. GitHub's [rate limits for the REST API](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) page lists both limits.

The token only reads public repositories. Threadsift keeps it sealed on your Instance with `THREADSIFT_SECRET_KEY` ([Keep the secret key](self-hosting.md#keep-the-secret-key)) and sends it only to `https://api.github.com`.

## Create and save the token

1. Open [GitHub's new fine-grained token page](https://github.com/settings/personal-access-tokens/new?name=Threadsift&description=Threadsift+reads+public+repositories+for+pasted+links+at+a+higher+request+limit&expires_in=365). The link fills in the name, a description and an expiry of 365 days ([pre-filling token details](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)). If GitHub says the expiry is above the limit of your account or organization, choose a shorter expiry on the form.
2. Leave every permission as it is, and generate the token. Every token can read public repositories, so none is needed.
3. In Threadsift, open Settings, paste the token into the GitHub token section, and choose **Save token**.
4. Choose **Verify token**. Threadsift asks GitHub for your hourly limit and shows how many requests are left.

## Replace, remove or let it expire

- **Replace.** Paste a new token and choose **Save token**. The new token replaces the old one, and Threadsift does not need to read the old one.
- **Remove.** Choose **Remove token**. The Instance goes back to anonymous reads. Removing works even when the saved token can no longer be read.
- **Rejected or unreadable token.** When GitHub rejects the saved token, or the Instance cannot read it, a repository Paste keeps the Item's earlier content. The Item's row and Reader link to Settings. Save a new token or remove the token, then paste the link again. Threadsift does not fall back to an anonymous read.

## When the token cannot be read

When Settings says "This instance can no longer read the saved token", follow [Keep the secret key](self-hosting.md#keep-the-secret-key). **Verify token** works again once Threadsift can read the saved token, or after you replace it.

To replace the token, set `THREADSIFT_SECRET_KEY` to a valid key first. While the key is missing, **Save token** and **Verify token** are unavailable, and **Remove token** still works.
