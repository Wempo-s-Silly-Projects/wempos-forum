# Get your own forum

This gives your community its own copy of Wempo's Forum, on your own free
Cloudflare account. You don't need to type any commands.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Wempo-s-Silly-Projects/wempos-forum/tree/community)

Already have your copy? Skip to [getting updates](#getting-updates). Pressing
the button again starts a second forum.

## Before you start

You need two free accounts:

- [Cloudflare](https://dash.cloudflare.com/sign-up), where your forum runs.
- [GitHub](https://github.com/signup), where your copy of the code is kept.

## Steps

1. Press the button above and sign in.
2. Pick a name for your forum. It becomes part of your web address.
3. Keep the suggested database (a new one).
4. Type a `SETUP_SECRET`. It's your one-time owner code and needs **at least
   32 characters**: six or more random words is an easy way. Repeating
   a word or counting up is refused. Keep a copy.
5. Press **Deploy** and wait. The first time takes a few minutes.
6. Open your forum's address. Name your forum, pick its language, choose your
   username and password, and type your `SETUP_SECRET`. You're the owner.
7. The forum asks for your country and age once, like it asks every member.
   Answer that and you can post.
8. Open `/admin` on your forum. It asks you to set up two-factor sign-in with
   an authenticator app on your phone. After that, all the owner's tools open.

## Getting updates

In the Cloudflare dashboard, open your Worker, then **Deployments**, then
**View build history**. Open the menu next to the latest build and press
**Retry build**. Each build fetches the newest version of the forum, updates
your database and keeps your settings. If the admin pages ask for two-factor
sign-in after an update, set it up once and they open again. If an update
can't be done safely it stops, and your forum keeps running as it was. A file
you deleted comes back when the new version changes that file.

To stay on one version, look in the build log for the line that starts with
"To stay on exactly this version later" and add the build variable it names.
Remove the variable to get updates again. Old versions stop getting security
fixes, so don't stay on one for long.

The code in your GitHub repository stays as it was on the day you made it;
updates are added during each build. If you change one of the forum's own
files there, updates keep your change, unless a newer version changed the same
file too. Then the build stops and tells you which file.

## Your members' passwords

The first build makes a secret called `PASSWORD_PEPPER`, which protects your
members' passwords. Never change or delete it: nobody could sign in anymore.
Cloudflare doesn't show secrets again after they're saved. If you want to be
able to move your forum to another account or host later, replace it with your
own (at least 32 characters, really random) in your Worker's settings, under
**Variables and Secrets**, **before** you do step 6, and keep a copy. After
step 6 it's too late.

## If something goes wrong

Open your Worker in the Cloudflare dashboard and look at the latest build log.
The last few lines say what happened. If your forum says setup is locked, your
`SETUP_SECRET` is missing, shorter than 32 characters or too easy to guess. Add
a better one in your Worker's settings, under **Variables and Secrets**.

Stuck? [Ask on our issues page](https://github.com/Wempo-s-Silly-Projects/wempos-forum/issues).
Everything else about the forum is in [docs](https://github.com/Wempo-s-Silly-Projects/wempos-forum/tree/development/docs).

## Licence

Wempo's Forum is free software under the GNU AGPL, version 3 or later. If you
change your copy, you must offer your members the changed source code: set
`SOURCE_URL` in `wrangler.jsonc` to where you publish it.
