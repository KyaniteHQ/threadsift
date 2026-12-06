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
5. In Threadsift, open **Settings**, then **X posts**. Review **Per-item limit (USD)**, **UTC day limit (USD)** and **Daily check limit (USD)** before saving the token. The defaults are 1 USD per Item, 3 USD in total per UTC day for reading, and 5 USD per UTC day for the daily check and Check now. To change them, enter the three amounts and choose **Save limits**. The daily check limit is separate from the reading limits, so the most this Instance can spend on X in a UTC day is the sum of the day limit and the check limit, which the screen shows.
6. While a token is saved, Threadsift reads X's usage count once per UTC day if the day limit has room. This counts at most 0.20 USD against the day limit, even if you choose another reader and paste no links. Paste the token into **Bearer token** and choose **Save token**. With **Auto** selected, a pasted X link can spend credit as soon as the token is saved if the Grok Bot is unavailable and the grok CLI is absent. To use the paid reader for every pasted X link, choose **X API (paid)**.
7. To check the saved token, choose **Verify token**. Threadsift reads your credit balance and counts at most 0.20 USD against the UTC day limit.

While a token is saved, Threadsift also checks every stored X post with X once a day, in the first minutes after 00:00 UTC. It removes the X content of a post that X reports deleted, protected, suspended or deactivated, and reads an edited post again. X takes about half an hour or more to answer this check. Before it starts, the check reserves 0.001 USD for each stored post against the daily check limit, and afterwards it counts only what X billed: the credit balance did not change when we measured it with 10 posts. A check that does not fit the room left in the limit does not start, and Settings says why. **Check now**, under the limits, asks X about every stored post at once and removes what X no longer shows. It costs 0.005 USD for each stored post that X still shows, counted against the daily check limit, and it does not find edited posts. The screen shows the number of stored posts, what the daily check reserves and the most Check now can cost, and the last result of each check on its own line. When the limit has no room for the next 100 posts, Check now stops and keeps what it found; the next Check now continues after the last post it checked. When X removes a post, Threadsift also removes its author, date, summary and the other things made from it, drops open Proposals about it, and deletes every Export made before. A copy of an Export that you already downloaded and the Vault mirror's Git history still hold the post.

To replace the token, paste the new one and choose **Save token**. To stop paid reads, including the daily usage read and the daily check, choose **Remove token**. Stored X posts then stay as they are until you save a token again. Your saved limits and today's counter stay in place.
