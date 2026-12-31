# wempos-forum-cli

[Wempo's Forum](https://wempos-forum.com), but in your terminal :3

```sh
pnpm add -g wempos-forum-cli
wempos-forum          # the whole forum, full screen
wf feed               # wf is the short name
wf post 12
wf reply 12 "same here"
```

You need Node 22.18 or newer. It has no dependencies, but it gets better with [some programs you may already have](#better-with-friends).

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
- `--exact` gives whole dates, and `--original` posts in the language they were written in
- `--jq '.posts[].body'` takes a bit out of the answer (needs jq), and `--curl` prints a read as a curl command, without your sign-in
- `--site https://...` uses another forum (or set `WEMPOS_FORUM_SITE`)

For a long post, leave the text out and your own editor opens (`$EDITOR`). Or pipe it in: `cat post.md | wf post new -`. What you wrote stays as a draft when something goes wrong, the same draft the website has.

A few more nice ones:

```sh
wf home                          # the front page. wf tour shows you around
wf https://wempos-forum.com/posts/12   # a link to the forum works as a command
wf post code 12                  # the code in a post, on your clipboard too
wf post tick 12 2                # tick a box in your own checklist
wf emoji find heart              # find an emoji
wf language es                   # the website's words in your language, and posts translated to it
wf offline                       # posts you read are kept, and replies wait until you have a line again
wf desk                          # what's waiting, if you're an admin
```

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

## Better with friends

If you have these, the forum uses them. It works without any of them, and never installs one.

| Program | What it does here |
| --- | --- |
| [fzf](https://github.com/junegunn/fzf) | `wf pick`: find a post by typing, with the post (and its picture) next to the list. Also when you leave the number out, like `wf like` |
| [gum](https://github.com/charmbracelet/gum) | the same without the pane, nicer yes or no questions, and a box to write in when you have no `$EDITOR` |
| [chafa](https://hpjansson.org/chafa/), icat (Kitty, Ghostty) or imgcat (iTerm2, WezTerm) | pictures, right under the post |
| [mpv](https://mpv.io), [VLC](https://www.videolan.org) or [tplay](https://github.com/maxcurzi/tplay) | `wf play 12`: the YouTube links, videos and sounds the website has a player for (YouTube needs yt-dlp) |
| [bat](https://github.com/sharkdp/bat) | colours for `post code` and `--json` |
| [jq](https://jqlang.org) | `--jq` |
| a [Nerd Font](https://www.nerdfonts.com) | little icons: `wf tools set icons on` |

```sh
wf tools                                  # what you have, and what's used for what
wf tools set player vlc                   # picker, pictures, player, colours or ask. "off" and "auto" work too
wf tools set mpv-options -- --mute=yes    # options for one program. "none" takes them away
```

It's kept in `~/.config/wempos-forum/tools.json`. For one time only there's `WEMPOS_FORUM_PLAYER=vlc` and so on.

You can add commands too: put a program in `~/.config/wempos-forum/commands` and its name is a command. It gets what you type after it, and the forum's address in `WEMPOS_FORUM_SITE`. In `wf pick` it gets the post's number. Only programs you put there yourself ever run, and never on their own.

```sh
#!/bin/sh
# ~/.config/wempos-forum/commands/words: how long is a post?
wf post "$1" --jq .body | wc -w
```

What people post is never part of a command: these programs start without a shell, get cleaned texts, and only pictures that really are pictures.

## Signing in

```sh
wf signin
```

That opens the forum in your browser. You sign in there like always, and the website hands the app a sign-in of its own. The app never sees your password. Over SSH, or on a computer without a screen, it shows you the address to open somewhere else, and you type the code the website gives you.

If you're an admin or the owner, you're a plain member here unless you ask for more: `wf signin --desk`.

The owner of a forum has to switch this on. Where it's off, or the forum is older, `wf signin` asks for your name and password here. That works when the forum has no captcha, or the ALTCHA one, which the app solves itself. A forum with a captcha only a browser can do still lets you read. To use your name and password anyway: `wf signin yourname`.

If the forum has API keys switched on, you can make one on the website and use that: `wf signin --key`. It can do what you tick there, and nothing more: read, post, reply, react, notifications and saves.

A password is never saved. What's saved is the same session cookie a browser would keep, in `~/.config/wempos-forum/sessions.json`, and only you can read that file. `wf signout` ends it.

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

There's an experimental one that does the same things, minus the full screen mode, formatted text, translated posts, the other programs, the live connection (it looks every two minutes) and tab completion. It shares your sign-in with this one.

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

When this program breaks, it tells the forum you're on what broke, without anything you wrote or who you are. `DO_NOT_TRACK=1` turns that off.

## Licence

AGPL-3.0-or-later, made by ItsWempo.
