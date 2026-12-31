# wempos-forum-cli

[Wempo's Forum](https://wempos-forum.com), but in your terminal :3

```sh
pnpm add -g wempos-forum-cli
wempos-forum          # the whole forum, full screen
wf feed               # wf is the short name
wf post 12
wf reply 12 "same here"
```

You need Node 22.18 or newer. It has no dependencies.

## What it does

Pretty much everything the website does: reading, posting, polls, pictures, likes, walls, bookmarks, notifications, settings, two-step sign-in, and the whole admin desk if you're an admin.

```sh
wf help               # everything there is
wf help poll          # the ones about polls
```

A few things open the website instead, because a terminal can't or shouldn't do them: making an account, passkeys, kid accounts, and the take it down form.

With every command:

- `--json` gives you the raw answer, for scripts
- `--yes` skips the "sure?"
- `--spoilers` shows ||spoilers||
- `--site https://...` uses another forum (or set `WEMPOS_FORUM_SITE`)

For a long post, leave the text out and your own editor opens (`$EDITOR`). Or pipe it in: `cat post.md | wf post new -`.

## The full screen one

`wempos-forum` on its own opens it. `?` shows every key. Posts look like they do on the website: bold, lists, quotes, code with colours, and links always say where they really go. New replies turn up in the post you have open, and the list tells you when there are new posts.

```sh
wf quote 12 "so true"            # reply with their words on top
wf quote 12 "this" --part "..."  # only a part of them
wf share 12                      # copy the link
wf share 12 bluesky              # or x, reddit, mastodon --host your.server
wf watch 12                      # tell me when somebody replies
```

Colours only show in a terminal. Piped output is the plain text, and `NO_COLOR=1` turns them off.

## Signing in

```sh
wf signin
```

**Right now this only works on forums that let apps in.** wempos-forum.com checks people with a captcha only a browser can do, so there you can read but not sign in yet. A forum that uses the ALTCHA captcha is fine: the app solves that one itself.

Your password is never saved. What's saved is the same session cookie a browser would keep, in `~/.config/wempos-forum/sessions.json`, and only you can read that file. `wf signout` ends it.

## Other forums

It starts on wempos-forum.com, but any Wempo's Forum works, also old ones, all the way back to 1.0, and Forum Classic:

```sh
wempos-forum forums add forum.example
wempos-forum forums
wempos-forum forums use wempos-forum.com
wempos-forum forums remove forum.example
```

Every forum has its own sign-in, and nothing of one is ever sent to another. When a forum is too old for something, `help` doesn't show it. Some older forums (and Classic) have a captcha that only works in a browser. You can read those, but not sign in from here.

## Tab completion (bash)

Put this in your `~/.bashrc`:

```sh
source <(wempos-forum completion)
PS1='$(wempos_forum_unread)'"$PS1"   # shows how many notifications wait, if you like that
```

## The Rust version

There's an experimental one that does the same things, minus the full screen mode, formatted text, the live connection (it looks every two minutes) and tab completion. It shares your sign-in with this one.

```sh
git clone https://github.com/Wempo-s-Silly-Projects/wempos-forum
cd wempos-forum/clients
cargo build --release -p wempos-forum-cli   # makes target/release/wf-rs
```

## Working on it

Every command is one line in `commands.txt`, and both versions read that file. The tests fail when the forum gets something new that has no command yet.

```sh
node --test clients/cli/tests/*.test.js     # from the forum's folder
node clients/cli/tests/server.js            # a little forum on your computer, to try things on
```

`versions.txt` says which version of the forum brought what. A new address goes in there too. To try the app on a real old version: `node clients/cli/tests/old-forum.js v5.30.0` (needs the whole git history).

## Licence

AGPL-3.0-or-later, made by ItsWempo.
