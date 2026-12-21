# copyright agent (DMCA) runbook

the forum has a built-in copyright page at `/copyright` (text in
`api/legal.ts`, `COPYRIGHT_MARKDOWN`). it explains takedown notices
(17 U.S.C. § 512(c)(3)), counter-notices (§ 512(g)) and the repeat-infringer
policy (§ 512(i)). it's linked from the footer on every page, always, and
guests can read it even with `login_required` on.

**the agent is NOT registered yet.** until it is, the page says so and the
address and phone lines say "not filled in yet". the safe harbor in § 512(c)
only applies once an agent is designated, both on the site and with the US
Copyright Office. so this part matters, and an adult has to do it.

## what an adult needs to do

do this in a person's own words and own account. Claude and the agents never
register anything, and never put up an address.

1. **who's the service provider?** 37 CFR 201.38(b)(1) wants the provider's
   *full legal name*. for a hobby site that's usually the adult who's legally
   responsible for it (not a minor). decide this first. it's the same open
   question as in `/mnt/project-files/coppa/README.md` ("who is the legal
   operator").
2. **pick addresses, and never use a home address.**
   - the **agent's** mailing address (201.38(b)(4)) can be a PO box. a PO box
     or a mail-forwarding address is the way to go.
   - the **service provider's** address (201.38(b)(1)) has to be a *street*
     address. a PO box is only allowed with a waiver from the Register of
     Copyrights, which is granted when publishing a street address would
     put someone's personal safety at risk (201.38(b)(1)(ii)). the waiver
     request is free: email `poboxwaiver@copyright.gov` with the provider's
     name, the PO box, why a street address isn't safe, and a reply email.
     wait for the waiver before registering with the PO box.
   - another option is a paid registered-agent or takedown service, whose
     own business address is used.
3. **phone number:** the agent needs one (201.38(b)(4)). use a separate
   number (for example a free VoIP number), not anyone's personal phone.
4. **register online** at the Copyright Office's DMCA designated agent
   directory (dmca.copyright.gov). fee: **$6** (37 CFR 201.3(c)(24)). list
   alternate names people would search for: "Wempo's Forum",
   `wempos-forum.com`, `beta.wempos-forum.com` (201.38(b)(2)). the
   registrant attests the info is true and that they're allowed to make the
   designation (201.38(c)(2)).
5. **renew every 3 years** ($6 again), or the designation expires
   (201.38(c)(4)). put a reminder somewhere. any change to the details also
   has to be updated with the Office (201.38(c)(3)).

## then update the page

in `api/legal.ts`:

- fill `DMCA_AGENT` (`provider`, `providerAddress`, `mailingAddress`,
  `phone`; `email` is already `LEGAL_CONTACT`);
- set `DMCA_AGENT_REGISTERED = true`;
- bump `LEGAL_UPDATED`.

`tests/legal-pages.test.ts` fails if those get out of step (details filled
in but the flag still false, or the other way round). shipping it to
production needs Wempo's OK like any release.

## handling a notice (admins)

no new tools: this uses what moderation already has.

1. **check it's complete** (the six items on the page). if items 2–4 are
   there but something else is missing, write back and ask; don't just
   ignore it (§ 512(c)(3)(B)(ii)).
2. **remove it quickly:** hide the post or reply (or remove the upload).
3. **record a strike, per incident:** give the author a warning that says
   "copyright notice", names the post and says what was removed. several
   notices about the same posting are one strike. that warning is the
   strike count.
4. **tell the author** what was removed and why, and send them a copy of the
   notice **without** the sender's phone and address (the page promises
   that). if they write back informally ("removed by mistake?"), take
   another look; only a formal counter-notice starts the restore clock.
5. **counter-notice:** check it has the four items. send a copy (with the
   author's name, address and phone, which the law requires) to the person
   who sent the notice, saying the post comes back in 10 business days.
   restore it between 10 and 14 business days after the counter-notice came
   in, unless they first tell you they've filed a court action. remove that
   strike once it's restored.
   - **Copyright Claims Board (CCB) instead of a court:** a claim filed with
     the CCB (ccb.gov, costs the sender about $40) counts as the "court
     action" that keeps the post down after a counter-notice (17 U.S.C.
     § 512(g)(2)(C)). if the sender says they filed one, ask for the CCB
     docket number and look it up on ccb.gov before keeping the post down;
     no real docket entry means restore on the normal schedule. if it's
     real, tell the poster: they can opt out of the CCB within 60 days of
     being served, and we restore the post once they opt out or the claim
     is dismissed or closed. note the docket number with the case emails.
6. **repeat infringers:** at 3 strikes (`REPEAT_INFRINGER_STRIKES`), ban
   the account. a "clear piracy account" (mostly exists to share full copies
   of other people's movies, music, games, software, books...) can be banned
   sooner. a withdrawn notice or a successful counter-notice removes the
   strike.
7. **keep the emails** (notice, counter-notice, what you did) for 3 years
   after the case is closed (`NOTICE_RECORD_YEARS`), then delete them. the
   copyright page and privacy policy both promise that.

never share notice details with ChatGPT or post them publicly.
