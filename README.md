# Square Ump

A small web app for cricket associations to collect umpire availability and allocate umpires. Any association can have its own separate account; it was first set up with the Parramatta District Cricket Association (PDCA).

- **Umpires** sign in, tell us which days they can umpire, and later see their own appointments.
- **The appointments officer** gets each competition's next round from PlayHQ automatically, picks the grades that need umpires, sees who is available for each game, allocates umpires (one or two per game, per day for two-day games), gets warnings for clashes, and publishes a report that matches the one emailed today.

It is a static site (no build step). The data lives in **Supabase** (Postgres with row-level security, email sign-in, and one Edge Function that reads PlayHQ). Each environment (dev, staging, prod) has its own Supabase project.

> **Try it first, no setup.** With the default config the app runs in *demo mode*: data stays in your own browser, "sign in" just asks for an email address, and *Load sample data* adds made-up fixtures and ten sample umpires with made-up availability. Open `index.html` through any web server (e.g. `python3 -m http.server`) and use `admin@demo.test`.

## How a round works

1. **Open Allocate.** There is nothing to set up: the app reads the PlayHQ fixture list by itself (when it is missing or older than 12 hours) and shows **one tile per competition – Senior, T20 and Junior – for that competition's next round.** Each tile shows the dates, the match types PlayHQ gives its games (`Two Day`, `One Day`, `T20`), how many grades are picked and `filled/needed` umpire slots. If a competition has a two-day round, the one-day games that start on that round's second Saturday get **their own extra tile** (own date, own grades in the popup) so both weeks can be done together. Tiles are grouped into **sets** (the appointment work for one stretch of play) with a line between sets, and **Load more**, centred below, adds the next set.
2. **Click the tile**, then **Select grades** → a popup lists that competition's grades playing the round with a tick box and a game count. The committee usually asks for only some grades, so tick those (use *1 umpire / 2 umpires* per grade when needed). The tile's slot total follows the ticks: 5 grades × 3 one-day games = 0/15. A two-day game counts one slot per day. Your choice is remembered for the next round.
3. **Click the tile** → the **Assign** board for that competition only, listing only the ticked grades (the *Select grades* button is there too). For a two-day game the drop-down lists *Available both days* first, and picking someone for Day 1 also fills Day 2 when they are free. Drop-downs are sorted: available umpires first, then no reply, then unavailable/already busy. ⚠ appears for anything questionable (unavailable, double-booked that day in the same competition). **Suggest allocations** fills only empty slots using umpires who said *Available*: the most reliable first (the share of their published appointments this season they kept rather than pulled out of; pull-outs they took back do not count, and someone with no record counts as fully reliable), then those with fewer games, so the work is shared. The drop-downs themselves list names in last-name order.
4. **Availability tab** shows everyone's answers for the round and who hasn't replied yet. The **Availability** page in the top bar is the whole season at a glance: a tab per competition, a row per umpire, a column per upcoming playing date (past dates are hidden unless you tick *Show past dates*), with a count of available umpires under each date. Click a cell to override an umpire's answer (✓ → ✗ → blank; a dot marks cells the officer set), click a date to list only the umpires free that day, or type a name to find someone.
5. **Publish** → umpires see their appointments. One button carries the state: **Publish**, then **Published ‹time›** (greyed out) while nothing has changed, then **Re-publish** after any later change (an allocation, the grades picked, a fixture update, or an umpire pulling out), with **Unpublish** beside it. The tile on the Allocate page shows the same status as a tag. Finished rounds move to **Past allocations** at the bottom of the Allocate page; click one to open its board, where its umpires can still be changed and the round saved and published again. **Report & email** → **Download PDF** (made by the app itself, nothing to print), copy the BCC list, or open an email draft.

**Umpire availability** is asked once for the whole season and is **separate per competition**, so an umpire can be available for Senior and not for Junior on the same date, and can be appointed to more than one competition on the same day without a warning. If every game in a competition is the same length (all two-day, or all one-day) umpires answer **by round** (Round 2 → Day 1 / Day 2); if lengths are mixed, as in Juniors, they answer from a **plain list of dates**.

## Members

The **Members** page is the association's list of people. Each person has two things:

- **Membership**, set by the officer: **Waiting for approval** (applied through the join link in Settings; they can already give availability), **Member**, **Suspended** (on the profile only; a suspended member is not appointed or asked for availability) or **Rejected**. *Not a member* is someone whose availability came in with a spreadsheet only.
- **Umpiring**, never set by hand and separate for each association: a member is an **Active umpire** once they have said Available to at least one date this season (or chosen a game as a player umpire). With no answers, or Not available to everything, they are an **Inactive member**, kept for the association's communications (*Email inactive members*).

The list shows Umpiring and Membership, with search and a *Show* filter. People waiting for approval are always at the top, then everyone by last name. Anyone who has given availability can be picked on the Assign board; people who are not members (yet) are listed under *Available Non-Member*, and suspended or rejected people are never offered. Click **Approve** to make an applicant a Member; tick rows to approve or reject several at once. Approving, rejecting and suspending are also on the member's profile, with member since. Members keep their own details (name, date of birth, address, mobile, accreditation); officers set membership, membership type and member since.

### Moving an association to Square Ump

*Bring in your existing lists* on the Members page, in this order:

1. **Membership file** — the association's own list, pasted from Excel or Google Sheets or chosen as a CSV file, with a heading row. Columns are found by name, in any order: First name, Last name (or Name), Email, Mobile, Date of birth, Address, Accreditation, Membership type and Member since. Everyone in the file becomes a member; whether they are an Active umpire follows their availability. *Check it* shows who is new and who is already on the list before anything is saved. Members already on the list keep their own details; only membership type and member since are updated, and only where the file has them (a suspension stays). The old one-line format (`First name, Last name, email, mobile, accreditation no.`) still works.
2. **Availability files** — one per group (each competition's own form): pick the group, then paste or choose its file (see below).

After that, new members apply through the join link and give their availability in the app.

## Player umpires

Player umpiring is a feature the platform owner switches on for each association that asks for it (`platform_set_flag`, below). Once it is on, the appointments officer sets it up in **My Organisation → Settings → Player umpires**, which also holds what it is called (empty = “Player umpire”) and the line members are shown about it (empty = nothing shown). When it is off, members only give their availability; games already chosen stay on the boards. When it is on, a member can umpire in two ways, and can do both:

- **Availability** (everyone, unless they only choose games as a player umpire) — tick the association's groups they umpire (any mix), answer each date for those, and the appointments officer gives them games. The groups and the player-umpire option sit together in a card headed with the association's name; the date form comes next, then the games chosen as a player umpire. Player umpiring is never ticked for them. The tick boxes only show or hide parts of the page. Every ticked competition is sent with Save, whether it is a first submit or an edit, so every one of its dates must be answered Available or Not available — a blank date stops the save and is highlighted. Unticked competitions are not checked. Senior, Junior, T20 and Player umpire each show their own status at all times, ticked or not (*Not submitted*, *Unsaved changes*, *✓ Submitted*); Save is greyed out until a ticked part changes and sends only the ticked parts — an unticked competition, Full umpire or Player umpire keeps what was last saved. A game is given back by removing it and saving. Competitions they don't tick are hidden from the form and are left exactly as last saved, and the officer's Availability page doesn't count them as missing.
- **Choose my own games (player umpire)** — Senior games only, as PDCA allows player umpires in the Senior competition alone: pick a round, narrow it to a grade if they like, then choose any game in it (Day 1, Day 2 or both days of a two-day game). Choosing a game does not touch their date answers, so the officer's Availability sheet only ever shows regular availability. One game per competition per day.

Once a member has submitted, the form folds into a short **My availability** summary (each competition with how many dates are available and not available, and any games chosen), leaving room for their appointments; **Edit availability** opens the form again and **Cancel** puts back what was saved. **Umpires only ever get games the officer has published.** Publishing stores a copy of the allocation on the round, and members see that copy; anything the officer changes afterwards (including player umpires added to the board) reaches them only when the officer presses **Re-publish**. A pull-out stands: an umpire who says Available again, or chooses the game again as a player umpire, is never put back automatically — the officer decides and publishes. The game's *no longer available* note and the Allocate banner go once the officer puts someone new in that game. A game a player umpire chose stays on when its grade is ticked and unticked again. **Suggest allocations** puts a player umpire back in their own game first when its place is empty, then fills any other empty places with full umpires; it never puts them in any other game. *You said you can't do this* shows on an appointment until the officer publishes that round again; if they are still on the game after that, the appointment stands. Both are saved with the one **Save** button. When the appointments officer next opens **Allocate** or an **Assign** board, each new choice is put on the board: the game is turned on (so its grade shows as selected for that round) and the member's name is filled in with a **Player umpire** tag. The report and PDF show them as `NAME (PLAYER UMPIRE)`. If the game already has an umpire, a second place is opened; if both places are taken, the game is flagged instead. If a member gives a game back, their name comes off again — unless the officer has already put someone else there, in which case the officer's choice stands. A player umpire's choice comes before their date answers, within that competition only: on a day they chose a Senior game, they are listed first (*Player umpire (chose this game)*) in that game and are kept out of every other Senior game that day (*player umpire elsewhere*). In Junior and T20 they are a full umpire as usual, going by the availability they gave, and Auto-fill never uses them. The officer can still swap them for a full umpire; the **Player umpire** tag follows the person, so putting them back brings the tag back. If the chosen game's grade is not selected, only that one game is turned on; the grade stays unticked in **Select grades** (marked *1 player umpire game*) until the officer ticks it, which turns on the rest of the grade. A game an umpire says they can't do is no longer listed under their **My appointments**. If a player umpire presses *I can't do this* on a published game they chose, the game is given back, they are marked Not available that day, the officer is told and the place is freed; a game that was on the board only for them goes off it and is no longer marked as a player umpire game in **Select grades**. The round's **Availability** tab shows each choice as a *Player umpire* cell (the season Availability sheet still does not). Members choose from a list of each upcoming round's games (the round's fixture list), which never shows who has been allocated.

## Bringing a season's availability in from a spreadsheet

**Availability → Import from a spreadsheet** takes the sheet an association already keeps (the Google Form responses), so umpires do not answer everything again. Copy the rows out of the sheet, including the heading row, and paste them in, or choose a CSV file.

- **Columns** are matched to the season calendar by round name (`Round 1 - 20th & 27th Sep`) or by the dates written in the heading. A column whose dates are not in this season is reported and skipped.
- **Cells** read `Day 1, Day 2`, `Day 2`, `Not Available`, `Yes`, `No` or blank. Anything else is counted as "not understood" and left alone.
- **Rows** are matched to members by email (if the sheet has an email column) or by name. Tick the box to add the people it does not know as **non-members**, which needs an email for them.
- **Check it** shows what would happen before anything is written. Importing replaces that competition's answers for the dates in the sheet and leaves every other date and competition alone.

### Members and non-members

Only an active member can be appointed, so the availability grid marks anyone else **Non-member** and the count under each date is members only. On the Assign board a non-member who is available appears in their own **Available Non-Member** group at the bottom of the dropdown, and choosing one raises the warning "Not an active member", the same as any other warning.

## Membership and alerts (Settings)

- **Membership**: the **membership types** the association offers, each with its own fee (Ordinary, Junior, Life, or whatever it uses). Members are given one of these on the Members page. Renewal and payment are not built yet.
- **Send alerts to**: where to email when an umpire pulls out.

### Turning down an appointment

A published appointment on the umpire's page carries an **I can't do this** button. Doing nothing means they are standing: there is no "accept". Pressing it marks them **Not available** for that day in the same competition, which runs the withdrawal below, and the appointment is then marked "You said you can't do this".

### When an umpire pulls out after a round is published

If an umpire turns down an appointment, or changes an answer to *Not available* for a date they have already been given a game on, the app takes them off those games (the slots go back to empty and the game is flagged on the board), tells the umpire what happened, shows the officer a banner on the Allocate page until they dismiss it, and queues an email to the **Send alerts to** address.

The email goes through the `mail_queue` table; sending it needs a mail sender wired to that queue, which is not built yet. Everything else works: the slot is freed and the banner appears.

## Associations (accounts)

The app holds many associations, each completely separate: its own officers, umpires, PlayHQ organisation, fixtures, availability and allocations.

- **Starting one (platform owner):** in the Supabase **SQL Editor** of the project, run
  ```sql
  select platform_setup_association('pdca', 'Parramatta District Cricket Association', '<PlayHQ organisation ID>', 'officer@example.com');
  ```
  This creates the association (or updates its name and PlayHQ ID if it exists) and makes that email its appointments officer. More officers: `select platform_add_officer('pdca', 'someone@example.com');` and to remove one, `select platform_remove_officer('pdca', 'someone@example.com');`. One email can be an officer of several associations. Nobody can create an association or change its PlayHQ ID from inside the app; the PlayHQ ID is never stored in the repo.
- **Features (platform owner):** switch a feature on or off for one association with `select platform_set_flag('pdca', 'player_umpire', true);` (or `false`). The app reads the flags each time the association is opened.
- **Who sees what:** someone who signs in with an officer's email sees the officer pages (Allocate, Availability, My Organisation); everyone else sees the umpire pages.
- **My Organisation → Settings** (officers only): rename the association, set where alerts go, add or remove officers, set up groups, membership and (if switched on) player umpires, and copy the **link for umpires**. Umpires open that link, sign in, add their name and wait for approval.
- **Switching:** anyone in more than one association (an officer of several, say) switches from the menu at any time: **My Organisation → Switch association** for officers, the account menu for umpires. **Your associations** lists them all too.
- **Read-only:** an association can be set to `plan = 'suspended'` by hand, which makes it read-only. The tool is free and says nothing about plans or payment.

## One-time setup for the product owner

Do this once per environment (dev, staging, prod), each with its own Supabase project.

1. **Create the project** in Supabase (Sydney region). In the SQL Editor run `supabase/migrations/0001_schema.sql` to `0006_platform_setup.sql` in order.
2. **Put the project's URL and publishable key** (both public by design) in [`js/config.js`](js/config.js). Leave them blank for demo mode.
3. **Authentication → URL Configuration:** set the Site URL and add the app's address (for local work `http://localhost:8000/**`) to Redirect URLs.
4. **Email:** Supabase's built-in sender allows only 2 emails an hour per project. Set up custom SMTP (for example Resend) under Authentication → Emails → SMTP Settings, then raise the hourly email limit under Authentication → Rate Limits. Google sign-in is optional (Authentication → Sign In / Providers).
5. **Fixtures:** deploy `supabase/functions/playhq` (see its README) and add the secrets `PLAYHQ_API_KEY` and `PLAYHQ_TENANT` (`ca`) under Edge Functions → Secrets. The PlayHQ key is never put in the repo, in chat, or in the browser.
6. **Make yourself the product owner:** add your email to `platform_admins`. Then create the first association as described above, open the site, sign in, and send umpires the link from Settings.

## Match reports

After each game, every umpire on a published round fills in a short **match report**. Admins turn this on and set the questions under **Settings → Match Reports**.

- **Questions:** a new form has PDCA's eight: Attended the Game, Start and End Time, Play Status, Scores, Match Result, Who Won, Any Incidents to Report? and General Comments. More wait in the **Question Bank** (pitch, outfield, spirit of cricket, captains, lost time, scorer provided). Admins add or remove bank questions, change their wording, reorder them, and write their own. Answer types: yes or no, a list, start and end time, score, a team, a number, a rating from 1 to 5, and short or long text. A question can be **asked for each day** (two-day games ask Day 1 and Day 2, one-day games once) or **for each team**. A yes/no question can ask for details when the answer is Yes. Each choice in a list can be offered for all games, two-day games only or one-day games only (Match Result: *Outright win* and *First innings win* for two-day games, *Win* for one-day games). Grade, game, venue, date, player umpire and partner come from the appointment and are never asked.
- **Umpires** see *Match Reports* at the top of My Appointments from the start time of the game's last day (a two-day game opens when Day 2 starts; with no start time, from midnight): *Fill in report*, due a set number of days after the game (2 by default), or with no due date at all. Answers are kept on the device until sent. A report can be sent and edited until its **due date** (set by the admin: the game's last day plus 0 to 7 days, or no due date), then it **locks**: umpires can read what they sent but not change it. From the Reports page an admin opens one report again for **24 hours** (*Allow edit for 24 hours*, or *Close editing now*), even one that was never sent. A sent report's card leaves the top of My Appointments 4 days after the game; every game is under **Past Appointments** on My Profile with its report status (Report Due, Submitted, Open for Edit, Report Closed) and a button to fill it in, change it or read it. A sent report can be cleared with *Clear all*; two-day games ask each team's 2nd innings too. **Questions follow the answers:** an umpire who wasn't there skips everything else for that day (for a one-day game, the whole form); a day abandoned with no play skips that day's questions, and if every day had no play (a day they missed may still have had play, so it does not count) only Match Result, Incidents and General Comments are asked (any question can be ticked *Still ask when play was abandoned*). Admins can also make any question depend on an earlier answer (*asked when* / *not asked when* it is one of chosen answers): Who Won is not asked after a Draw, Tie, No result or Abandoned. A question that isn't asked is never required, and its answers are not saved. Admins can **preview** the form as an umpire sees it, for a one-day or a two-day game.
- **Admins** open **Reports** (still there, with the reports already sent, when match reports are turned off): a week at a time (Monday to Sunday; a two-day game counts in the week it finishes), every competition together with a competition filter, and *Submitted / Not Submitted / Needs Attention* (an incident reported). The list shows each umpire (tap for their answers); the **Detailed View** switch turns it into one table with one row per umpire: the appointment, then a column per question. One **Filter** button holds the competition and status filters, each with its count; pick several at once (statuses do not overlap, so they add together; nothing picked shows everyone). *Email … not submitted* (BCC) and the Detailed View switch sit above the list.
- Start-up asks one question, not eight: `0014_start_context.sql` adds `start_context()`, which returns the signed-in person's memberships, officer roles, associations and features in one request (it runs as that person, so the same row-level rules apply). Without it the app starts the slower way, so run it on each project (staging, then live).
- Reports are kept in the `match_reports` table (migration `0011_match_reports.sql`): an umpire can write only their own report, only for a published game they were on, and (migration `0012_report_lock.sql`) only until the due date unless an admin reopened it (`report_reopens`; the association's time zone, set under Settings → Association (`config.timezone`; Sydney for one that has not set it), decides when a day ends); admins read every report in their association. The questions are kept on the association (`config.reportForm`).

## Notes

- **Fixtures** come from the PlayHQ API, through the `playhq` Edge Function: it checks the caller is an officer of the association, reads the association's PlayHQ organisation ID from the database, and answers in the shape the app reads. The browser never sees the key. The app asks for all of an association's grades in one request, and the PlayHQ seasons and grades are cached for five minutes.
- **Privacy:** other umpires see names on a published round (as on the emailed report) but never email addresses or mobiles. Unpublished allocations are only visible to officers. Umpires cannot approve themselves.
- **Sending allocation emails automatically** is not built yet. For now the app prepares the report, the BCC list and a draft; you send it.
- Published rounds update live: if you change an allocation after publishing, umpires see the change.

## Development

```
npm test                   # unit tests for the allocation logic, fixture import, PlayHQ function and Supabase mapping (Node 20+, no dependencies)
python3 tests/mobile_check.py   # every page at phone size (390px): saves screenshots and reports anything cut off or off screen
supabase/tests/run-rls.sh  # the row-level security rules, against a local Postgres
```

`js/logic.js` holds all the allocation rules, `js/fixtures.js` the import, `js/store-*.js` the two back-ends (Supabase and demo), `js/views-*.js` the screens.

## Member profiles

The **Members** list shows only name, status, member since and membership type, with buttons to draft an email (addresses in BCC) to all active or all inactive members. Personal details — email, mobile, date of birth, address, accreditation number and **accreditation provider** (filled in by the member) — are on each profile.

Signing up asks only for a first and last name; everything else (mobile, date of birth, address, accreditation) is added later with **Edit my details**.

Members open **their own profile** by tapping their name at the top: their personal details once (with **Edit my details**), then a card for **each association they belong to** — membership type, status, games umpired, pull-outs, fulfilment rate and past appointments there. **Member since** is editable by the member for each association (lists loaded from a file may not have it); left alone, it stays the date the association approved them. Availability and upcoming games stay on their home page.

**Past allocations:** a finished round never locks. It always opens on its Assign board, so an admin can change its umpires at any time (an umpire replaced on the morning, say) and Save, then Publish or Re-publish it again.

Officers click any member's name (Members page, the season Availability sheet, or a round's Availability tab) to open their profile: membership details (type, fee, status, **Member since**, which is set when a member is added or approved and can be changed there), this season's availability (click a date to change it, as on the Availability sheet), status (approve or reject a new registration; make a member active or inactive), upcoming and past appointments in this association, games umpired here, pull-outs and fulfilment rate (the share of their published games they kept).

The profile also lists the member's memberships with **other associations** — association, type, active or past, since when — and nothing else from them. An officer sees a member's lines in other associations (membership only, nothing else) when the member belongs to their association; the database rules enforce that.

## What the database rules enforce

- An association's rounds, fixtures, season calendar and published games can be read only by its officers and people with a member record there, not by anyone who happens to be signed in.
- A pull-out ("I can't do this" / Not available after publishing) can only be recorded for yourself: both the email and the umpire id must match your own member record.
- Officers can change only what the association decides about a member: Active, membership type and Member since (and the member's availability). A member's own details (name, date of birth, address, mobile, accreditation) are changed only by the member. Officers can delete a record only to turn down a registration that is still waiting for approval.
- Alert emails can only be queued by an association's officers and members, and only to the address set in its Settings.

The rules are in `supabase/migrations/0002_rls.sql` and tested by `supabase/tests/rls.sql`. A new table needs a grant as well as a policy (see `0005_grants.sql`).

## Groups and weeks (for any association)

**Groups** are sets of grades an association allocates together (Settings → *Groups and grades*). Each group has its own tile on Allocate, its own availability for members, and its own report section. Nothing is built in: the first time an association's fixtures load, its groups are suggested from its own competition names (Sydney Shires → *Shires*, Frank Gray Shield → *Frank Gray*), in the order PlayHQ lists them, with keys made from the names. The officer renames, adds and removes groups, moves grades between them. Every grade of a group is listed in *Select grades* on Allocate, unticked until the officer ticks the grades that need umpires that round. Player umpires choose games only in the groups ticked under Settings → *Player umpires* (none until the officer ticks some). A group added after members have answered shows to them as *Newly Added* until they tick it (then *Not submitted*). The *My availability* summary is headed with the association's name, and a member of several associations sees a summary card for each, with *Open* to switch to it.

**Allocate works by calendar week** (Monday to Sunday, `org.weekStart` to change it). Each week lists one tile per group with only that week's games: Friday night, Saturday and Sunday together. A two-day game belongs to the week it starts in, where both days are allocated; its second day is shown under the next week as *continuing*. Tiles show the week's day(s), the match types, "continues …" for second days, and either *x / y filled* and the publish state, or *Choose grades* when none are selected yet. *Load next week* adds the following week.

Changing groups rebuilds the weeks the next time Allocate opens; games keep their allocations.

## Branding

The approved artwork is in `brand/`, exactly as supplied (see `brand/README.md`); it is kept in the repo but not deployed. Don't redraw or recolour it. `python3 scripts/make-brand-assets.py` makes everything the site serves into `img/brand/`, from the pack's own pixels: the blue app icon (`app-icon-blue.png`) for the browser tab (cropped close), iOS and the installed app; the colour logo (`logo-symbol.png` and `wordmark.png` laid out as in the banner, with its larger wordmark); the stacked logo with its stray banner strip cleared; and the dark-background logo lifted off `banner-dark.png`. A changed image always gets a new file name, as phones keep images by name. Pages draw the logo with `logo()` from `js/brand.js`: `'horizontal-dark'` on dark backgrounds (the blue top bar, the phone sign-in photo), `'horizontal'` on white (the desktop sign-in card), `'stacked'`, and `'icon'` where space is tight. Brand colours: blue `#1638A8`, mint `#3EE6B0`.

## Hosting (Cloudflare Pages)

One Pages project per environment, each watching one branch (`dev`, `staging`, `main`). The build command is `npm run build` and the output folder is `dist`. The build points the site at that environment's Supabase project from two environment variables (both public values): `SUPABASE_URL` and `SUPABASE_ANON_KEY`. Each deployed address must also be added to that Supabase project's Authentication → URL Configuration. Secrets (the PlayHQ key) never go in Pages; they stay in Supabase.

## Staging tests (real data, after every deploy)

Every push to `staging` runs `.github/workflows/staging-e2e.yml`: it waits until Cloudflare Pages is serving that commit
(`/version.json` carries the commit), then signs in to the real staging site as three test accounts and checks it with real data. The tests are Playwright + TypeScript,
in `e2e/` (see `e2e/README.md` for the folders and how to run them on your own computer): the officer and an umpire in Parramatta,
and, in the staging-only test association (made-up fixtures from a faked PlayHQ, dated from today), availability and the Assign
board, a new person joining and being approved, and past rounds, match reports and statistics. Every test leaves the data as it found it.

One-time setup (staging only):
1. **Cloudflare Pages -> `square-ump-staging` -> Settings -> Variables and secrets (the Production environment: that project's production branch is `staging`):** add `PASSWORD_LOGIN` = `1`, then redeploy.
   This shows a "Test accounts" password sign-in. It only accepts addresses ending `@thirdumpire.test`. Never set it on production.
2. **Supabase (staging) -> Authentication -> Users -> Add user** (tick Auto Confirm User): `test-officer@thirdumpire.test`,
   `test-umpire@thirdumpire.test`, `test-applicant@thirdumpire.test`, each with its own long random password.
3. **Supabase SQL editor:** run `supabase/staging/test-users.sql` (makes them officer / member / not-yet-member of `pdca`). Safe to re-run.
   Migrations `0006` and `0007` must already be run (the test takes the applicant's request back under the 0007 rule).
4. **GitHub -> Settings -> Secrets and variables -> Actions:** add `TEST_OFFICER_PASSWORD`, `TEST_UMPIRE_PASSWORD`, `TEST_APPLICANT_PASSWORD`.

Run it by hand any time from the Actions tab (Run workflow). Under the run's Artifacts, click `playwright-report.html` to open the report
(every test's steps and screenshots); `playwright-report-full` (zip) adds traces and videos of failures.
