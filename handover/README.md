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

Not done yet. The plan: a fresh agent that has never seen this repository
gets only this kit, a sealed backup, a rehearsal envelope and a key, and is
timed from a bare folder to a working forum with the data back. Write the
result and the time here when it has happened.
