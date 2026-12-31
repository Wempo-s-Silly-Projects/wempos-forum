# Hand-over kit

Everything someone needs to keep Wempo's Forum going for a week without
Wempo: get a working copy on a clean computer, put the data back from a
backup, reach the owner-held secrets the safe way, and know what to do when
something breaks.

| File | What it's for |
|---|---|
| [RUNBOOK.md](RUNBOOK.md) | Clean computer to a working forum with real data, step by step. Start here. |
| [SECRETS.md](SECRETS.md) | The sealed envelope: how Wempo seals the secrets and how the trustee opens them. No agent ever sees a value. |
| [WHAT-BREAKS-IF.md](WHAT-BREAKS-IF.md) | Something is wrong right now: find what you're seeing, do the steps. People first, then break-ins, lost data, downtime. |
| [ONLY-WEMPO-KNOWS.md](ONLY-WEMPO-KNOWS.md) | What's still only in Wempo's head, and where each thing should go. |
| `bin/` | The scripts behind `pnpm handover:backup`, `:restore`, `:drill`, `:seal`, `:unseal`. |
| `schedule/` | The weekly backup + drill job for Wempo's Mac. |
| `recipients.txt`, `envelope-recipients.txt` | Public age keys that backups and the envelope are sealed for. |

## The commands

```bash
pnpm handover:backup              # sealed copy of the live database (a read; needs a Cloudflare login)
pnpm handover:restore <backup>    # put a backup into the local database, checked against its manifest
pnpm handover:drill [backup]      # restore into a throwaway setup, prove it whole, boot it, report
pnpm handover:seal                # Wempo, in his own Terminal: seal the secrets
pnpm handover:unseal <envelope>   # the trustee, in their own Terminal: put them where they're needed
```

Only `pnpm handover:unseal --wrangler` changes anything online: it sets the
secrets on the live Worker (add `--only NAME` to set just one). Loading a
backup into a live database is always a person typing `wrangler` by hand
(RUNBOOK step 9).

## Run the drill every week (Wempo's Mac)

```bash
sed "s#REPO#$HOME/wempos-forum#" handover/schedule/com.wempos-forum.drill.plist > ~/Library/LaunchAgents/com.wempos-forum.drill.plist
launchctl load ~/Library/LaunchAgents/com.wempos-forum.drill.plist
```

Sundays at 09:00 it takes a sealed backup and drills it. Results:
`~/wempos-forum-backups/weekly.log` and `drill-reports/`.

## Rehearsal

Done twice on December 26, 2026. Each time a fresh AI agent got a clean
Debian 13 computer with only this kit, a sealed copy of the December 17 data, a
fake envelope and a key.

| | First run | Second run, after fixes |
|---|---|---|
| Forum up, showing the posts | 2 min 34 s | 2 min 0 s |
| Signed in with a password (envelope opened) | 3 min 5 s | 2 min 22 s |
| Restore drill passed | 3 min 56 s | 3 min 17 s |

All 183 tables matched both times. A person will be slower: plan an hour.

**Again on December 31, 2026, on the plain JavaScript version** that is live now
(commit 86507969): steps 2 to 7 on a new copy of the code, with the same sealed
data and fake envelope. All 183 tables matched, the newer migrations went in by
themselves, a sign-in with the envelope's pepper worked (a wrong password was
refused), and the drill passed in 74 seconds. This computer already had the
tools, so step 1 wasn't tried again, and it was the agent that wrote the kit, not a
fresh one.

**The emergency guide** was tested with questions it had never seen, answered
from the kit alone and marked against a separate key:

| Round | Guide | Score |
|---|---|---|
| 20 new questions | first version | 25% |
| 14 new questions | rewritten | 48% |
| 10 new questions | with round 2's gaps filled | 42% |

So it covers what we thought of, and only part of a real surprise. The gaps from
round 3 are filled too, but not tested again. A large part of what's missing is
in ONLY-WEMPO-KNOWS.md, such as who decides after a month without word.

**Never rehearsed:** steps 8 to 10 (anything on the live site), the pause and
undelete commands, a real envelope, the weekly job on Wempo's Mac, and macOS,
Fedora or Windows.
