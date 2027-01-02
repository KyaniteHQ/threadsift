# Add an X API Bearer token

The paid X API reader uses credit from your X developer account to read public posts for your self-hosted Instance. The token is optional.

## Before you create an app

X says "requiring your end users to register applications for the purpose of using your tool or service could result in enforcement actions". [Restricted uses of the X API, Multiple applications](https://docs.x.com/developer-terms/restricted-use-cases#multiple-applications)

On August 18, 2026, X staff answered a question about a free kit that each person runs locally: "distributing a completed kit that other people run by creating their own Developer App isn’t permitted." [X staff's reply](https://devcommunity.x.com/t/clarification-on-distributing-a-local-x-api-setup-kit-where-each-user-creates-their-own-developer-app/273564/2)

If you create an app to use with Threadsift, you accept that enforcement risk for your X developer account.

Saving the Bearer token needs a secret key. If **Save token** is unavailable, follow [Keep the secret key](self-hosting.md#keep-the-secret-key) before you create the app.

## Create and save the token

1. Sign in to the [X Developer Console](https://console.x.com) and create an app for your reading library. Give it a name.
2. In the app description, say that you send post text to an AI provider for a Digest, as [X staff requested](https://devcommunity.x.com/t/clarification-on-monetization-and-use/279055/5). Use 10 to 200 characters. For example: "I save public X posts in my personal reading library. I send post text to a third-party AI provider to make a title, Topic, Tags and key points, and send these to it again to sort my library." If the form also asks for a use case, enter the same text there. The description must name both steps: post text goes to your Provider for a Digest, and the Digest, Topic and Tag data made from it go to the Provider in later AI tasks. X has not confirmed this step in writing for Threadsift ([X developer terms](../architecture/decisions-and-evidence.md#x-developer-terms)).
3. Check that the app has pay-per-use access in the Developer Console. Check your prepaid balance and buy credit if needed. If your developer account has an IP allowlist, add the public IP address your Instance uses to reach X.
4. In the app's keys and tokens settings, generate and copy its app-only Bearer token.
5. In Threadsift, open **Settings**, then **X posts**. Review **Per-item limit (USD)**, **UTC day limit (USD)** and **Daily check limit (USD)** before you save the token, and choose **Save limits** after a change. The daily check limit adds to the day limit. The screen shows the most this Instance can spend on X in a UTC day. The Digests of the Items that these reads save use your Provider, and these limits do not bound that cost.
6. Paste the token into **Bearer token** and choose **Save token**. A saved token can spend credit even when you paste no X link: Threadsift reads X's usage count once per UTC day if the day limit has room, and counts it against the day limit. After you save a token, Threadsift also reads the X links in your library that wait for a reader, inside the UTC day limit. With **Auto** selected, a pasted X link can spend credit as soon as the token is saved, when the Grok Bot is unavailable. To use the paid reader for every pasted X link, choose **X API (paid)**.
7. To check the saved token, choose **Verify token**. Threadsift reads your credit balance and counts the read against the UTC day limit. Settings shows the most it counts.

While a token is saved, Threadsift checks every stored X post with X once a day, shortly after 00:00 UTC, and removes the X content of a post that X no longer shows. X records a delete with a delay, so a post deleted shortly before a check is removed by the first check that runs after X has recorded the delete. **Check now**, under the limits, asks X about the stored posts and removes the X content of every item whose post X no longer shows. If Check now has to wait, Settings shows it as running with nothing checked yet, and a later scheduled run continues it. It costs one post read, at the price that Settings shows, for each stored post that X still shows, counted against the daily check limit. A daily check that does not fit the room left in that limit does not start, and Settings says why. When the limit is too small for all stored posts even on a day without another check, Settings and the library page name the limit to set. When the limit has no room for another post, Check now stops and keeps what it found, and the next Check now continues after the last post it checked. If Restore replaces the library, Threadsift discards both checks’ progress. The daily check can run again that day within the remaining limit. Press **Check now** again to check the restored posts yourself. A removed post also deletes every Export made before, but an Export you downloaded still holds the post. The [Daily copies](self-hosting.md#keep-a-daily-copy-in-a-bucket) in your bucket hold it until newer copies replace them.

To replace the token, paste the new one and choose **Save token**. To stop paid reads, including the daily usage read and the daily check, choose **Remove token**. Stored X posts then stay as they are until you save a token again. Your saved limits and today's counter stay in place.
