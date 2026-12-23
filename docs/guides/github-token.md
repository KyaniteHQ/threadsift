# Add a GitHub token

A GitHub token is optional. Without one, every program on your Instance's internet address shares GitHub's limit of 60 requests per hour. With one, the limit is 5,000 requests per hour for the token's owner ([GitHub's rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)). A Paste of a repository takes two requests.

The token only reads public repositories. Threadsift encrypts it with `THREADSIFT_SECRET_KEY` ([Keep the secret key](self-hosting.md#keep-the-secret-key)).

## Create and save the token

1. Open [GitHub's new fine-grained token page](https://github.com/settings/personal-access-tokens/new?name=Threadsift&description=Threadsift+reads+public+repositories+for+pasted+links+at+a+higher+request+limit&expires_in=365). The link fills in the name, a description and an expiry of 365 days. If GitHub says the expiry is above the limit of your account or organization, choose a shorter expiry on the form.
2. Leave every permission as it is, and generate the token. Every token can read public repositories.
3. In Threadsift, open **Settings**, then **GitHub**. Paste the token and choose **Save token**.
4. Choose **Verify token**. Settings shows how many requests are left this hour.

## Replace, remove or let it expire

- **Replace.** Paste a new token and choose **Save token**.
- **Remove.** Choose **Remove token**. The Instance goes back to reads without a token. **Remove token** works even when the saved token can no longer be read.
- **Rejected or unreadable token.** A repository Paste keeps the Item's earlier content, and Threadsift does not read without the token instead. Save a new token or remove the token, then paste the link again.

## When the token cannot be read

When GitHub in Settings says "This instance can’t read the saved token", follow [Keep the secret key](self-hosting.md#keep-the-secret-key). When it says that `THREADSIFT_SECRET_KEY` is missing, invalid or changed, set the key. Until then, **Save token** and **Verify token** are unavailable.
