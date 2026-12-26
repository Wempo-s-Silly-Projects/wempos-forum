# Get your own forum

This gives your community its own copy of Wempo's Forum, on your own free
Cloudflare account. You don't need to type any commands.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Wempo-s-Silly-Projects/wempos-forum/tree/community)

## Before you start

You need two free accounts:

- [Cloudflare](https://dash.cloudflare.com/sign-up), where your forum runs.
- [GitHub](https://github.com/signup), where your copy of the code is kept.

## Steps

1. Press the button above and sign in.
2. Pick a name for your forum. It becomes part of your web address.
3. Keep the suggested database (a new one).
4. Fill in the two secrets. Each needs **at least 32 characters**. Typing six
   or more random words is an easy way. Use a different phrase for each, and
   save both somewhere safe, like a password manager.
   - `PASSWORD_PEPPER` protects your members' passwords. Never change it.
   - `SETUP_SECRET` is your one-time owner code.
5. Press **Deploy** and wait. The first time takes a few minutes.
6. Open your forum's address and add `/setup` to the end. Type your
   `SETUP_SECRET`, then choose your username and password. You're the owner.
7. Write your first post.

## If something goes wrong

Open your Worker in the Cloudflare dashboard and look at the latest build log.
The last few lines usually say what happened. If the setup page says setup is
locked, your `SETUP_SECRET` is shorter than 32 characters.

## Licence

Wempo's Forum is free software under the GNU AGPL, version 3 or later. If you
change your copy, you must offer your members the changed source code: set
`SOURCE_URL` in `wrangler.jsonc` to where you publish it.
