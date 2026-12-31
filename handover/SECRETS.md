# The sealed envelope

The forum runs on a handful of secrets that only Wempo holds. If he's away
and something needs a redeploy, or he loses his laptop, those secrets have to
reach the right person, and nobody else. This page is how.

**The one rule:** the secret values are typed in by a person, in that
person's own Terminal, and they only ever exist on screen for them. No AI
agent ever types, reads, relays or stores them. `pnpm handover:seal` and
`pnpm handover:unseal` refuse to run inside an agent's shell (or any shell
that isn't a real terminal) for exactly this reason. Don't paste a value into
a chat, an issue, a commit, or a Claude/ChatGPT window, ever.

## What's in it

| Secret | What it does | If it's lost |
|---|---|---|
| `PASSWORD_PEPPER` | mixed into every password hash, IP hash, 2FA seal and admin ticket | **nobody can sign in with their password.** It can't be read back out of Cloudflare. This is the one that matters most. |
| `SETUP_SECRET` | guards first-time setup | make a new one |
| `RELAY_TOKEN` | let Wempo Accounts check passwords with the forum; Accounts is offline since 2026-12-31 | nothing today |
| `CHAT_LINK_TOKEN` | linked forum accounts to Wempo Chat, offline since 2026-12-26; the code no longer reads it | nothing today |
| `AUTOMOD_KEY` | AI moderation helpers | new one |
| `ANUBIS_SECRET` | signs bot-check pass cookies | new one; visitors redo the bot check once |
| `ALTCHA_SECRET` | signs the bot check's puzzles | new one; visitors redo the bot check once |
| `AGENT_TOKENS` | API keys for AI agents | new ones, hand them out again |
| `RESEND_API_KEY` | recovery emails | new key in Resend |
| `OWNER_RECOVERY_KEY` | recovering or handing over the owner's account | new one |
| `IMAGE_SCAN_PASSWORD` | the picture scanner's account, if in use | new one from the scanner's provider |
| `TURSO_AUTH_TOKEN`, `TURSO_PLATFORM_TOKEN` | Turso, if in use | new ones in Turso |
| `TENOR_API_KEY` | old GIF key; the code no longer reads it | nothing |

Plus free-text **account recovery notes**: Cloudflare login and its 2FA
recovery codes, GitHub recovery codes, the domain registrar login, and the
email account all of those reset through.

The list lives in `handover/bin/envelope.js`. A test fails if the forum ever
starts reading a secret that isn't on it, so the envelope can't silently go
stale.

## Step 1: the trustee makes a key (once, on their own computer)

The trustee is the person who takes over while Wempo is away. **It has to be an
adult:** they can do everything Wempo can, and that includes opening members'
reports and the pictures waiting for a check. Those are an adult's job. Anyone
younger can't be the trustee, and gets no key, envelope or login from this kit.

They run, in their own Terminal:

```bash
brew install age                     # Fedora: sudo dnf install age
mkdir -p ~/.wempos-forum && chmod 700 ~/.wempos-forum
age-keygen -pq -o ~/.wempos-forum/trustee.key
```

`-pq` makes the long, post-quantum kind of key, the same kind as Wempo's. It
needs age 1.3 or newer (`age --version`). `age` refuses to seal one file for a
long key and a short one together, so everybody uses the long kind.

That prints a **public key** starting `age1pq1...`. The public key isn't secret:
add it as a line to `handover/envelope-recipients.txt` and
`handover/recipients.txt` (a normal PR is fine). Wempo adds his own public key
too, so he can open his own envelope and backups.

The **secret key** file (`trustee.key`) never leaves the trustee. They also
print it (`cat ~/.wempos-forum/trustee.key`, then print the page) and keep the
paper somewhere safe, because a dead laptop takes the key with it.

## Step 2: Wempo seals the envelope (on his Mac, in Terminal.app)

```bash
cd ~/wempos-forum
git pull
pnpm handover:seal
```

It asks for each secret without showing it (Enter skips one), asks for the
pepper twice to catch typos, then for the recovery notes. Out come two files
in his home folder:

- `wempos-forum-envelope-YYYYMMDD.age`: the sealed envelope.
- `wempos-forum-envelope-YYYYMMDD.label.txt`: what's inside by name, the date
  and a checksum. No secrets, safe to print.

Where the values come from: the Cloudflare dashboard never shows a secret
again after it's set, so each value has to come from wherever Wempo saved it
when he made it (password manager, notes). If one is lost for good, see
"If it's lost" above. For the pepper that's a big deal: the live site still
has it, so **don't overwrite or delete it there**, and see WHAT-BREAKS-IF.md,
"Every password is suddenly wrong". To save it, see the next part.

### Nobody saved the pepper?

The live site can hand Wempo a sealed copy of its own pepper. It's locked with
Wempo's public key before it leaves the site, so nobody else can read it, not
even someone who gets into Wempo's account.

Wempo's key is in the code since December 30, 2026. It works on the live site
once a release carries it there. **LIVE**: that's a normal release and needs
Wempo's OK. Without a key in the code it's off.

1. Wempo's key is `wempo.key` on his own computer. The secret key stays there
   and gets printed. (Lost it? Make a new one as in Step 1, and put its public
   key in `PEPPER_COPY_KEYS` in `api/pepper-copy.js` instead of the old one.)
2. Before the release, he checks that the key in the code is really his: whoever
   owns that key can read the pepper. In his own Terminal:

   ```bash
   age-keygen -y ~/.wempos-forum/wempo.key | shasum -a 256
   ```

   It must print exactly this:
   `5819c5bcea53fdbf674e4188d126017dc4c6603d29eb41d503d2faa70902eb10`.
   Anything else: stop, and take the key out of the code.
3. Once that's live, Wempo signs in as the owner (with 2FA on) and opens
   `https://wempos-forum.com/api/owner/pepper-copy`. A file called
   `pepper-wempos-forum.com-....age` downloads. It doesn't work while the
   maintenance page is up.
4. He tests it in his own Terminal, against a local copy with real data
   (RUNBOOK steps 4 to 6). If his forum password works there, the copy is good:

   ```bash
   pnpm handover:unseal ~/Downloads/pepper-wempos-forum.com-....age --identity ~/.wempos-forum/wempo.key --dev-vars
   ```

5. **Right after the test**, he stops the local forum (Ctrl+C) and deletes the
   readable pepper and the members' data from that folder:

   ```bash
   rm -r .wrangler/state .dev.vars
   ```

6. He keeps the `.age` file in two places, and the printed key somewhere else.
7. The key comes out of `PEPPER_COPY_KEYS` again, which turns the download off.

Beta has its own pepper, so a copy from beta doesn't work for the live site.

## Step 3: put the envelope in two places

- A USB stick in the trustee's hands (or a drawer they can open), with the
  printed label taped to it.
- A second copy somewhere that isn't Wempo's house: the trustee's own cloud
  drive is fine. It's encrypted; without the trustee's key it's noise.

Re-seal (Step 2 again) whenever a secret changes. The label's date tells the
trustee which envelope is newest.

## Step 4: the parts that aren't a secret value

Some access is better *shared* than sealed. Wempo does these once, for a trustee
who is an adult (step 1):

- **Cloudflare:** add the trustee as a member of the Cloudflare account
  (Manage Account, Members, Invite) with the Administrator role. Free plans
  allow members. Then the trustee can deploy and restore with their *own*
  login and never needs Wempo's password.
- **GitHub:** make the trustee an owner of the Wempo-s-Silly-Projects
  organization, so they can merge and run Actions.
- **Domain:** public records say `wempos-forum.com` is registered with
  Cloudflare and paid until November 21, 2028. Check that auto-renew is on
  (**Domain Registration**, **Manage Domains**) and that the card and the
  account's email address still work, so it can't expire unnoticed.
- **Backups:** give the trustee a copy of the newest backup with the envelope.
  Without your Mac or a Cloudflare login they have no other way to get one.

## When the trustee opens it

Only when Wempo says so, or when he's been unreachable long enough that the
forum needs a hand: 8 days without word (Wempo, 2026-12-30). Write that number
and the trustee's name on the label.

From then on the trustee may do everything Wempo can do (Wempo, 2026-12-31):
restore, roll back, renew, ship fixes and changes, and run the forum with the
admins. The house rules hold for them as they do for Wempo: free plan only,
members' data and passwords go to nobody, and anything about the law or money
goes to Wempo's parent or guardian.

```bash
cd ~/wempos-forum
pnpm handover:unseal ~/wempos-forum-envelope-YYYYMMDD.age --identity ~/.wempos-forum/trustee.key --names
```

- `--dev-vars` puts the secrets into the local copy's `.dev.vars`, so real
  members' passwords work there (RUNBOOK step 6).
- `--wrangler` (with `--env beta` for beta) sends each one straight into
  `wrangler secret put` on the **live** site (RUNBOOK step 9). It overwrites
  every secret in the envelope, so to fix one, add `--only NAME`.
- `--show-notes` prints the recovery notes, for the trustee's eyes only.

## Rehearsals

Drills use a fake envelope whose name ends in `.rehearsal.age`, made from a
JSON file of made-up values that says `"rehearsal": true`
(`pnpm handover:seal --rehearsal fake.json --out x.rehearsal.age`). Those are
the only envelopes an agent may open, and they hold nothing real.
