# What only Wempo knows (as of 2026-12-30)

Everything here lives in one head today. Each line says where it should end
up. Ticked lines are done.

## Secrets (go in the sealed envelope, SECRETS.md)
- [ ] The values of the 11 Worker secrets on the live forum, above all
      `PASSWORD_PEPPER`. That one isn't saved anywhere outside the live site
      (Wempo, 2026-12-30), so never overwrite or delete it there.
- [ ] The same for the blog, which has its own Worker and secrets. (Wempo
      Accounts and Wempo Chat have some too, but both are offline since
      December 2026, so nothing depends on them.)

## Logins (shared access, SECRETS.md step 4, or envelope notes)
- [ ] Cloudflare account login and 2FA recovery codes. Better: add the
      trustee as an account member.
- [ ] GitHub account recovery codes. Better: make the trustee an org owner
      (an org member already exists besides ItsWempo).
- [x] Which registrar holds `wempos-forum.com` and when it renews: Cloudflare,
      November 21, 2028 (public records, checked 2026-12-26).
- [x] Whether the domain's auto-renew is on: yes (Wempo, 2026-12-30).
- [ ] Where the newest backup is, for someone who can't use Wempo's Mac.
- [ ] The email account all of the above resets through.
- [ ] Resend, Turso and Google Cloud (Tenor) dashboards, if they still matter.

## Decisions (go in GOVERNANCE.md, or the label on the envelope)
- [x] Who the trustee is: picked (Wempo, 2026-12-30). The name goes on the
      envelope's label and to the admins, not in this public file, so nobody
      can pretend to be them.
- [x] After how many days without word the trustee may open the envelope: 8
      (Wempo, 2026-12-30).
- [x] What the trustee may do with it: everything Wempo can do (Wempo,
      2026-12-31). So the trustee has to be an adult, because that includes
      reports and waiting pictures (SECRETS.md, step 1).
- [ ] Someone checked that the trustee is an adult, before they get a key, the
      envelope or a login.
- [ ] Who decides after a month without word.
- [ ] A code word, so the trustee can tell a real message from a scam. Say it in
      person, don't write it here.
- [ ] Who the forum's admins should contact if the site is down.
- [ ] A line from Wempo, somewhere the admins can see it, that says who the
      trustee is. Otherwise they can't tell a real one from a fake one.
- [ ] Which adult (parent, guardian, lawyer) handles legal mail and emergencies
      when Wempo can't.

## Habits (now written down in this kit)
- [x] How to go from a clean computer to a working copy: RUNBOOK.md.
- [x] How to take, check and restore a backup: RUNBOOK.md steps 4, 7, 8, 9.
- [x] What to do when something breaks: WHAT-BREAKS-IF.md.
- [x] The house rules (pnpm only, `pnpm run deploy` only, free plan only, no
      force pushes, migrations checked by name): AGENTS.md and RUNBOOK.md.
