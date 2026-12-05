# Add an X API Bearer token

The paid X API reader uses credit from your X developer account to read public posts for your self-hosted Instance. The token is optional.

## Before you create an app

X says "requiring your end users to register applications for the purpose of using your tool or service could result in enforcement actions". [Restricted uses of the X API, Multiple applications](https://docs.x.com/developer-terms/restricted-use-cases#multiple-applications)

On August 18, 2026, X staff answered a question about a free kit that each person runs locally: "distributing a completed kit that other people run by creating their own Developer App isn’t permitted." [X staff's reply](https://devcommunity.x.com/t/clarification-on-distributing-a-local-x-api-setup-kit-where-each-user-creates-their-own-developer-app/273564/2)

If you create an app to use with Threadsift, you accept that enforcement risk for your X developer account.

Your Instance needs a secret key to save the Bearer token. If **Save token** is unavailable because the key is missing, follow [Keep the secret key](self-hosting.md#keep-the-secret-key) before creating the app.

## Create and save the token

1. Sign in to the [X Developer Console](https://console.x.com) and create an app for your reading library. Give it a name.
2. In the app description, explain that you plan to send post text to your Provider for a Digest, as [X staff requested](https://devcommunity.x.com/t/clarification-on-monetization-and-use/279055/5). Use 10 to 200 characters. For example: "I save public X posts in my personal reading library. I plan to send post text to a third-party AI provider to summarize it." If the form also asks for a use case, enter the same text there. Threadsift sends the text of a post read through the X API to your Provider to make its Digest, and the other AI tasks send the resulting Digest, Topic and Tag data to it. The app description must name both steps before you save the token. X has not confirmed the step in writing for Threadsift. [X developer terms](../architecture/decisions-and-evidence.md#x-developer-terms)
3. Check that the app has pay-per-use access in the Developer Console. Check your prepaid balance and buy credit if needed. If your developer account has an IP allowlist, include the public IP address your Instance uses to reach X in the account's allowlist settings.
4. In the app's keys and tokens settings, generate and copy its app-only Bearer token.
5. In Threadsift, open **Settings**, then **X posts**. Review **Per-item limit (USD)** and **UTC day limit (USD)** before saving the token. The defaults are 1 USD per Item and 3 USD in total per UTC day. To change them, enter both amounts and choose **Save limits**.
6. While a token is saved, Threadsift reads X's usage count once per UTC day if the day limit has room. This counts at most 0.20 USD against the day limit, even if you choose another reader and paste no links. Paste the token into **Bearer token** and choose **Save token**. With **Auto** selected, a pasted X link can spend credit as soon as the token is saved if the Grok Bot is unavailable and the grok CLI is absent. To use the paid reader for every pasted X link, choose **X API (paid)**.
7. To check the saved token, choose **Verify token**. Threadsift reads your credit balance and counts at most 0.20 USD against the UTC day limit.

To replace the token, paste the new one and choose **Save token**. To stop paid reads, including the daily usage read, choose **Remove token**. Your saved limits and today's counter stay in place.
