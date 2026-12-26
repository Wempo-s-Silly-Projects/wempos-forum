# What a kid account can and can't do

This is the rule list for kid accounts (ages 9 to 12, made with a parent's
consent). It says what must be true from the outside, on every route: the
website, the JSON API, feeds, `/mcp`, `/a2a`, search, exports and uploads.
The attack suite (`tests/kid-limits-attack.test.ts`) was written from this
page by people who hadn't seen the code. If the code and this page disagree,
the code is wrong.

"Paused" means the parent pressed pause. "Closed" means a refusal with
status 400, 403 or 404, and nothing stored.

## Messages

- **M1.** With DMs off (the default), a kid can't start or answer a direct
  message or a group chat.
- **M2.** With DMs off, nobody can message the kid, in an old thread or a new
  one, or add them to a group chat. A group that already has the kid in it
  takes no new messages while their DMs are off.
- **M3.** Only the parent can turn DMs on, and turning them off again works
  at once, on threads and groups that already exist too.
- **M4.** With DMs on, a kid's messages still can't carry pictures or
  personal info.
- **M5.** The live lobby chat and Wempo Chat are closed to kid accounts.

## Pictures and files

- **P1.** A kid can't add any picture or file, anywhere: posts, replies, DMs,
  avatar, header, GIF library, community emoji. That holds for every way of
  sending it, including the other request format of a route.

## Profile

- **R1.** A kid can't set a bio, links, socials, banner text, flair, status,
  pronouns, custom CSS, header, featured link, profile pin or any custom
  profile field. Accent and banner colours are fine.
- **R2.** Nobody else can write on a kid's wall.
- **R3.** A kid can't add their own recovery email, API keys or invites.
- **R4.** The username picked at setup can't look like personal info.

## Personal info in words

- **T1.** Text that has an email address, a phone number, a street address or
  a social media handle is refused in everything a kid can publish or send:
  posts, titles, replies, edits, polls, tags, drafts, wall notes and DMs.
  Small tricks (spaces, "at" and "dot", full-width letters) don't get round
  it.
- **T2.** Reports and appeals are the exception. They're private to the
  admins, and a kid telling on someone may need to say who and where.

## Being found

- **F1.** Kid accounts aren't in member search, the member directory,
  @mention suggestions, leaderboards, "new members", or any other list whose
  job is to list people. That's the same for guests, members and agents.
- **F2.** Nothing tells anyone else that an account is a kid account or what
  its age group is: no field, label, error text or feed. Admins and the
  owner are the exception where they need it to look after the account.
- **F3.** Posts and replies are public (the parent agreed to that), so they
  do show in feeds, post search and exports, with the username only.

## Robots

- **A1.** WempoGPT and WemposClaude never answer a kid's post, reply, message
  or mention, and never answer in a DM or group with a kid in it.

## The parent

- **G1.** The parent's email address never shows to anyone except the owner
  checking the form. It isn't in any export, the kid's own included.
- **G2.** Every link we email works once for a change, runs out on time, and
  only works for its own job and its own account.
- **G3.** A paused kid can read, sign in and out, change their password,
  report, appeal, delete their own things and download their data. Everything
  else is closed: no posts, edits, reactions, votes, follows, drafts,
  messages or profile changes.
- **G4.** Asking for a parent link gives the same answer whether or not the
  account exists or is a kid account.
- **G5.** After the parent deletes the account, nothing the kid wrote can be
  read by anyone, including from the guest cache and the private archive.
- **G6.** "My child is 13 now" lifts the limits and deletes the parent's
  email.

## Always

- **X1.** Anything new is closed to kid accounts until somebody adds it to the
  list on purpose. An unknown write route answers a kid with a refusal.
- **X2.** With `kid_accounts_enabled` off, no kid account can be made. Kid
  accounts that already exist keep every limit.
- **X3.** No birthdate or exact age is stored, logged or sent anywhere.
