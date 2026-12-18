# Discord notifications: set up the bot

The Trip Board bot sends a member a direct message when someone mentions them with `@username` or writes a new comment or trip update. It only sends messages through Discord's REST API: it has no gateway connection, reads nothing and needs no privileged intents.

Do the parts in order. Each one ends with a check.

## 1. Create the bot

Use the Discord application that already handles the login.

1. Open <https://discord.com/developers/applications> and select the application.
2. Open **Bot**. Give it the name `Trip Board` and, if you like, an avatar.
3. Leave all **Privileged Gateway Intents** off. Leave **Interactions Endpoint URL** (under *General Information*) empty.
4. Press **Reset Token** and copy the token. Discord shows it once. Treat it like a password: whoever has it can write as the bot.

**Check:** the *Bot* page shows the bot's name, and you have the token in your password manager.

## 2. Invite the bot to the friends' server

A bot can only DM people who share a server with it.

1. Open **OAuth2** → **URL Generator**.
2. Select the scope `bot` only. Select **no** bot permissions.
3. Open the generated URL, choose the server you share with your friends and confirm. You need the *Manage Server* right there.

**Check:** the bot appears in the server's member list (shown as offline, which is normal).

## 3. Add the secret

In the GitHub repository open **Settings** → **Environments** → `production` → **Add environment secret**: name `DISCORD_BOT_TOKEN`, value the token from part 1.

For a deploy from a laptop (`pnpm push`), put `DISCORD_BOT_TOKEN=` into `deploy.env` instead.

**Check:** the secret is listed under the `production` environment.

## 4. Replace the installed `trip-board-deploy`

The server refuses every setting its deploy script does not know, and a deploy does not update the script. Do this **before** the next deploy that carries the token, from a checkout of the version you deploy:

```sh
scp -i ~/.ssh/trip-board-admin deploy/trip-board-deploy admin@<host>:trip-board-deploy.new
ssh -i ~/.ssh/trip-board-admin admin@<host> \
  'sudo install -o root -g root -m 0755 trip-board-deploy.new /usr/local/bin/trip-board-deploy && rm trip-board-deploy.new'
```

A copy from before this version stops the deploy with "key 'DISCORD_BOT_TOKEN' is not allowed in .env"; the running app stays as it was.

**Check:** on the server, `grep -c DISCORD_BOT_TOKEN /usr/local/bin/trip-board-deploy` prints `1`.

## 5. Redeploy

Run the deploy again: re-run the latest *CI* workflow run on `main`, or `pnpm push`.

**Check:** the deploy is green, and under **Account & settings** → **Discord notifications** the two switches can be used. If they are disabled and say that notifications are not set up on this server, the token did not arrive.

## 6. Test both switches

Every switch is **off** until the member turns it on (opt-in). You need two accounts in one trip; here *Tom* receives and *Aiko* writes. Tom must be on the server from part 2 and must allow direct messages from its members (server name → **Privacy Settings** → **Direct Messages**).

1. Tom turns on **Mentions**.
2. Aiko writes a comment on a spot: `@<tom's username> can you book this?` The username is the one the *Mentions* switch shows, not the display name.
3. Aiko writes a second comment without a mention.
4. Tom turns on **Messages**, and Aiko writes a third comment without a mention.
5. Aiko sends an update in the **News** panel.

**Check:** Tom gets a DM for step 2 (its link opens the spot's discussion), nothing for step 3, a DM for step 4, and a DM for step 5 whose link opens the News panel. *Messages* sends at most one DM per spot (or per trip's updates) every 10 minutes; mentions are never held back.

## Who gets nothing

- A member who does not share a server with the bot, or blocks direct messages from that server, gets no DM. Discord refuses it, and **Admin** → *Service health* counts it as refused. Nothing else happens.
- Suspended users, people who left or were removed from the trip, and the author never get one.

A failed DM is not retried. *Service health* shows how many DMs were sent, refused and failed per day.

## Turn it all off

- One member: turn both switches off on **Account & settings**.
- Everyone: delete the `DISCORD_BOT_TOKEN` secret (and the line in `deploy.env`) and redeploy. Mentions are still highlighted; nothing is sent.
- Also remove the bot: kick it from the server, and press **Reset Token** in the Developer Portal so the old token stops working.

**Check:** the switches are disabled and say that notifications are not set up on this server.
