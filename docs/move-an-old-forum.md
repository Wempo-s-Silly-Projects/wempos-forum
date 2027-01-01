# Moving your old forum here

got an old forum that's falling apart, or a host you want to leave? you can
bring its history along: topics, replies, names, dates, pictures, and your
members can sign in like before. this page is for the owner of that old forum.
you need to be the owner of the new one too, or sit next to them :3

no big real community has moved with this yet. so check the list of what's
missing, and look around yourself, before you tell everybody.

## What you need

A **backup of the database** of your old forum. Your old forum or its host lets
you download one. The file can be `.sql`, `.gz`, `.tgz`, `.tar` or `.zip`. These
can be read:

phpBB, XenForo, Discourse, MyBB, Flarum, vBulletin, Burning Board, SMF,
Invision Community, Vanilla, bbPress and NodeBB.

- **Discourse**: take the `.tar.gz` from Admin, Backups. Make it with uploads
  included, then your pictures are in it.
- **All the others**: the pictures aren't in the database, they get copied from
  your old forum's address. So leave the old forum online until they're here.
- **NodeBB** can also be read straight from its web address, without a backup.

The import has to be switched on first: it's the `community-import` module
([modules](modules.md)).

## On the page

1. Sign in as the owner, open the admin page and pick
   "bring your community in".
2. Pick your old forum's software and your backup file, and fill in the name
   and the old address.
3. Tick that you own the old forum (or its owner said yes), and that you told
   your members and gave them time to say no. Do that for real, please. A backup
   has no list of who said no, so nobody gets left out by themselves.
4. Press start and keep the page open.
5. Maybe it asks you something. Some backups don't say what an add-on kept from
   visitors, and then only you can know. It can also show you a few posts to
   compare with your old forum while you're signed out. Not sure? Say so. Then
   nothing gets sent.
6. When everything is up, you see how many posts and members came and what
   couldn't come. **Nobody can see any of it until you say go.**

Did it stop halfway? Pick the same file and press start again, it carries on.

## With one command

Nicer for a big file. You need a computer with a copy of the forum's code
(`pnpm install` once). Fill in the page like above, but press "make my command"
instead of start. Then:

```sh
pnpm import:run <backup file> <forum address>
```

It asks for the key from the page. The key works for this one import, for one
day, while you stay signed in on the page. It's shown once. Treat it like a
password, and don't put it in the command itself.

It asks you the same questions and waits for your yes before it opens anything.
When the forum says it's going too fast, it waits a minute and goes on. So a
really big forum takes a while. Did it stop? Run the same command again.

## What comes over

- Boards, topics and replies that a visitor could read **without signing in**,
  with their dates.
- The names of your members. A name that's already taken here gets a number
  behind it, and only letters, digits and `_` fit in a name.
- Pinned topics stay pinned, ten at most.
- Pictures in posts, 10 MB each at most. They come in by themselves after you
  open the forum, a few a minute, and every one goes through the same check as a
  new upload. Big forums need days or weeks for that. A post says so when a
  picture isn't there yet, or couldn't come.

Replies go three levels deep here. An answer that was deeper goes next to the
one it answers, with a quote of it.

Old topics are kept packed together, to save room. You won't notice: they read
like all the others. When somebody replies to one, it turns into an ordinary
topic. Two small things don't know all of them yet: a profile lists only a
member's newest ten old topics, and the date filters on the front page leave old
topics out.

## What doesn't come

- Private boards, private messages, hidden or deleted posts, and posts that
  still waited for approval. When a backup doesn't say if visitors could read a
  board, it counts as private.
- Polls, and files that aren't pictures.
- Avatars and profiles.
- Pictures that are too big, gone from the old forum, didn't pass the check, or
  don't fit in the database anymore.

What got left out is on a list. You can download it on the import page (CSV) and
see what and why.

## Old links

Links to your old topics and posts can lead to the same topic here. For that
your old domain has to point to the new forum: in Cloudflare, add the old domain
to the forum's Worker under Settings, Domains & Routes. Do that when the
pictures are in, because they come from the old address.

## Signing in

Members sign in with their old name and their old password. The first time can
take a moment longer.

That goes for members who never posted anything too, if the backup has a
password for them.

Somebody the old forum had banned, or never let in, can't sign in with their old
password here either. Their posts still come along.

For a few others it doesn't work: some old forums stored passwords in a way that
can't be checked here. Then the sign-in page tells them to ask you. On the import page you can look up their name and make a
link. Send it privately, to that person only: whoever has the link gets the
account. It works once, for 14 days.

## Privacy

- The backup is read on your own computer. The backup file itself is never sent.
- Sent are: the public posts, the names of members and the dates they joined,
  the pictures from a Discourse backup, the password hashes from the old forum,
  the key maps for old links, and the list of what was left out. That list can
  hold the name of a private board or the question of a poll, never a private
  post's text. Only the owner can read it. The email and IP addresses a
  backup keeps with each member are not sent.
- The password hashes are encrypted before they are stored, with a key made from
  the forum's `PASSWORD_PEPPER`. That secret is not in the database. If it is lost
  or changed, the old passwords can no longer be used.
- When a member signs in with their old password, the forum stores a new hash of
  its own and stops using the old one.
- Posts that were public on the old forum are public here, also for search
  engines, unless your forum keeps visitors out.
- A backup holds more than what is sent, such as email addresses and private
  messages. Keep the file somewhere safe and delete it when you no longer need it.

## Taking it out again

On the import page, press "take this old forum out again". The forum stops
showing it right away, and then deletes its posts, members, old password hashes
and pictures. Keep the page open until it is done. If it stops, press "carry on
taking it out".

If a post or a member of that old forum is on legal hold, nothing is deleted
until the owner lifts the hold.

**There is no undo.** What stays:

- topics somebody already replied to here, and the pinned ones: those are
  ordinary posts by now
- accounts of old members who already signed in here

You can bring the same backup in again later.
