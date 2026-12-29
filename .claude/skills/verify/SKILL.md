---
name: verify
description: Check a change by really running the forum locally and going through the part that changed. Use before committing a change to the Worker, the API or the browser code.
---

# Verify a change on the running forum

Everything here is local and uses test data: no Cloudflare login, no real
secrets, no live site. It works from a fresh clone in a cloud session.

1. Install and prepare once: `pnpm install --frozen-lockfile`, then
   `pnpm setup:local` (writes random local secrets if `.dev.vars` is missing
   and migrates both local databases). Don't print `.dev.vars`.
2. Start it in the background and wait until it answers, usually 10 seconds:

   ```sh
   pnpm dev > "${TMPDIR:-/tmp}/forum-dev.log" 2>&1 &
   until curl -sf http://localhost:8787/api/version; do sleep 1; done
   ```

   After a minute without an answer, read the log. `"commit":""` is normal here.
3. Go through the part that changed. For the API use `curl`; `/api/posts` answers
   `{"posts":[],"nextBefore":null}` on an empty database. For anything visual
   use Playwright with Firefox (free-software browsers only) and take a
   screenshot. If no browser is installed, say so instead of skipping it quietly.
4. Try something that should fail. Two that always should:

   ```sh
   # signed out: 401 session_expired
   curl -s -w ' %{http_code}\n' -X POST -H 'content-type: application/json' \
     -H 'origin: http://localhost:8787' -d '{"title":"x","body":"y"}' http://localhost:8787/api/posts
   # from another site: 403 origin_unverified
   curl -s -w ' %{http_code}\n' -X POST -H 'content-type: application/json' \
     -H 'origin: https://evil.example' -d '{}' http://localhost:8787/api/posts
   ```

5. Flows that need a signed-in member: ask the real Worker in a test with
   `forum()` (skill `wempos-forum-test-harness`), including one member who
   must not see or do it. In a browser: `pnpm e2e`.
6. Stop the server you started, then run `bash scripts/check.sh`.

Report the commands you ran and what came back, with the screenshot if there
is one. Don't report success without them.

Not available locally: the Workers AI binding, and the Anubis challenge
(`CAPTCHA=off`).
