# Handover notes for people and AI coding tools

Read this first if you are picking up this repo, whether you are a person or a tool such as Claude Code, Codex, Kiro or OpenCode. It says what the site is, how it is built and deployed, why it is built this way, and which steps only a human with the AWS or Cloudflare account can do.

More detail lives in [README.md](README.md) (file map), [DEPLOY.md](DEPLOY.md) (setup and day-to-day) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (diagrams; animated version at <https://wilsonkichoi.github.io/rams-architecture.html>).

## What this is

The team site for the Thurston Rams, a girls 6th to 8th grade flag football team. The owner is the coach. The audience is middle school players and their families, so the look is grown-up, not babyish.

- **Public:** home, schedule (practices and game days), questions to the team helper (chatbot), the flag football game played with made-up players (see "How the game works"), and the game's leaderboard without names.
- **Invited people only:** Squad (roster and player pages), Photos, the game with the team's own roster and its leaderboard, and changing the helper's team notes. Everyone invited has a type: **Parent**, **Player** or **Guest** (coaches are their own list). A parent or a player may invite guests, for example grandparents. A guest may look at the Squad and Photos: no uploads, no page edits, no team notes. A guest can play the game and, like everyone who is signed in, is on its leaderboard and may set the name shown there. A player may also edit her own page.
- **Coach only:** the Roster editor, the Invite list, the coach list, jersey numbers, who may edit which player page, deleting any photo.

Live at `https://thurston-rams.42init.workers.dev`.

## Hard rules

1. **No kids' names or other family details in anything public.** That means nothing in `public/`, no docs, no code comments, no commit messages, no PR text, no test fixtures, no screenshots. The same goes for email addresses of coaches and families. The roster, the coach list and the invite list live in Cloudflare storage, not in the code, and are only sent to signed-in people who are allowed to see them. Use made-up names and `example.com` addresses in examples and tests.
2. **No secrets in the repo.** The Cognito app client's secret lives in Cloudflare (Worker secrets), and the tokens the GitHub workflows use live in GitHub environments that only `main` may use. The Cognito pool id and client id in `wrangler.jsonc` are not secrets.
3. **No passwords for users, ever, including the coach.** Sign-in is email address plus a 6-digit emailed code. The owner rejected the Cognito hosted sign-in page, password sign-up, and 8-digit codes.
4. **Fail closed.** If sign-in is misconfigured, Squad and Photos stay shut. Do not add a bypass.
5. **Every push to `main` deploys to the live site.** Work on a branch and open a pull request. Run the tests first.
6. **The model never sees the roster.** Team notes are readable by anyone who asks the helper, so they must stay free of names, phone numbers and addresses.

## Stack

- One Cloudflare Worker (`thurston-rams`), plain JavaScript ES modules, no framework, no bundler, no `package.json`, no dependencies.
- Static files in `public/` served through the Worker (`run_worker_first: true`), so the Worker sets security headers and guards routes on every request.
- Cloudflare R2 bucket `rams-photos` (binding `PHOTOS`), private, no public URL.
- Cloudflare Workers AI (binding `AI`) for the chatbot. Model name is the `CHAT_MODEL` var.
- Cloudflare rate limit bindings: `CHAT_LIMIT` (8 a minute) and `AUTH_LIMIT` (5 a minute).
- Amazon Cognito user pool in `us-east-1`, created by `aws/cognito.yaml` (CloudFormation stack `thurston-rams-login`).
- GitHub Actions (`.github/workflows/deploy.yml`) runs `wrangler deploy` on every push to `main`. `.github/workflows/test.yml` runs the tests on every pull request and on every push to `main`. The deploy does not wait for the tests, so check them on the pull request before merging. `.github/workflows/publish-diagram.yml` copies `docs/architecture.html` to the owner's GitHub Pages repo when that file changes on `main` (see `docs/DIAGRAM.md`).
- Google Fonts for the lettering, loaded by the browser from `public/index.html` and `public/play.html`. It is the only thing a page loads from outside the site (the CSP in `src/index.js` allows nothing else).

## File map

| Path | What it holds |
| --- | --- |
| `src/index.js` | Router, security headers and CSP, same-origin check on writes, photo and player endpoints |
| `src/auth.js` | Sign-in against the Cognito API, cookies, ID token check |
| `src/store.js` | Safe changes to a JSON file in the bucket when two people save at once. Use it for every read-change-write of the invite list, the scores and the names |
| `src/images.js` | Takes the place, time and camera out of an uploaded photo (JPEG only; the page always sends JPEG) |
| `src/members.js` | Invite list, coach list and roles (`member`, `admin`) |
| `src/team.js` | Roster storage and the coach's roster edits |
| `src/chat.js` | Chatbot prompt, reply parsing, team notes |
| `src/rules.js` | Digest of the league's NFL FLAG rules, fed to the chatbot |
| `public/index.html`, `public/app.js` | The page and its script. No inline scripts (CSP forbids them) |
| `public/schedule.js` | Practices and game days. Shared by the page and the chatbot |
| `public/play.html`, `public/play.js` | The game's page and its doorway script. Public, and holds nothing about the team: it checks who is signed in and starts the game |
| `public/game/engine.js` | The game: rules, downs, routes, coverage and the play simulation. No page code, so the tests run it |
| `public/game/main.js` | The game's screens: taps, panels, menu, results, leaderboard. Everything under `public/game/` is public and holds nothing about the team; the roster comes from `/api/players` for members only |
| `public/game/view.js` | The picture of the field: the camera behind your team, the stadium, players, effects and on-field words |
| `public/game/art.js` | The pixel art, all drawn by code (players, crowd, ball, a small pixel alphabet). No image files |
| `public/game/sound.js` | Music and sound effects, all made in the browser from waves and noise. No sound files |
| `src/game.js` | The game's leaderboard |
| `src/names.js` | The first and last name a signed-in person typed for the leaderboard |
| `aws/cognito.yaml` | Cognito user pool and app client |
| `wrangler.jsonc` | Worker config, bindings and the non-secret vars |
| `test/site.test.mjs`, `test/game.test.mjs`, `test/helpers.mjs` | Tests with in-memory fakes for R2, Cognito and Workers AI. `site.test.mjs` imports `game.test.mjs`, so the one command (and CI) runs both |
| `docs/` | Architecture write-up and the animated diagram source. Before changing the diagram, read `docs/DIAGRAM.md`. Update the diagram only when the owner asks |

## Routes

- `GET` static files: public, the game under `/game/` included.
- `POST /auth/start`, `POST /auth/verify`, `POST /auth/logout`: sign-in flow.
- `GET /api/me`: public; says whether the visitor is signed in, a member, an admin. For a member also the name they typed for the leaderboard (`first`, `last`), what the board shows for them (`name`) and what it would show with nothing typed (`fallback`).
- `PUT /api/me`: members, guests too; your own leaderboard name, `{ first, last }`, both optional. Both empty takes it off again.
- `POST /api/chat`: public; rate limited.
- `/api/kb`: members; read and change team notes.
- `/api/players`, `/api/photos`, `/photos/*`: members.
- `GET /api/board`: public; the game's leaderboard as numbers only (wins, losses, points, touchdowns), no names.
- `/api/game`: members; the game's leaderboard. `GET` reads it. `POST` adds one finished game (`{ us, them, comp, att, yds, td, int, pulls, sacks, picks }`) to the sender's totals: for every member, guests too, checked for values a real game can produce, and at most one a minute per person.
- `/api/members`: admin; read the invite list and coach list (`GET`), or save the whole list at once (`PUT` with `people: [{ email, type, players }]` and `seen: [emails]`). `type` is `coach`, `parent`, `player` or `guest`; `players` are the player pages that person may edit (ignored for a guest); `seen` is everyone the coach's page had loaded, coaches included, so that a guest a parent added in the meantime is not dropped by the save, and someone removed in the meantime does not come back (those are answered as `stale`). An older `POST` with `{ invite, remove, coach, uncoach }` lists is still in the code; the page no longer uses it.
- `/api/guests`: parents, players and coaches; that person's own guests. `GET` lists them, `POST { email }` adds one, `DELETE { email }` removes one. At most 8 per person. Changes take effect at once.
- `PUT /api/roster`: admin; replace the roster. Removing a player deletes that player's bio and photo. Each row's `was` is the email address the page had loaded; an address the coach didn't touch stays as it is stored now, so a page left open can't bring one back. A player's email, if given, is put on the invite list and made an editor of that player's own page.

## Where the data lives

Everything that changes at runtime is in the R2 bucket `rams-photos`, not in git:

| Key | Content |
| --- | --- |
| `access/members.json` | The invite list: for each address who added it and when, its type (`parent`, `player` or `guest`), and for a guest a parent or a player invited, that person (`host`) |
| `access/admins.json` | The coach list |
| `access/holds/<email>` | Sign-in holds (see "How sign-in works", step 6) |
| `team/roster.json` | The roster: id, first name, last name, grade (6th, 7th or 8th), and optionally the player's own email address |
| `kb/notes.json` | Team notes the chatbot answers from |
| `kb/log.json` | Log of who changed which note |
| `players/<id>.json`, `players/<id>.<ext>` | Player bio, nickname, jersey number, editors, one photo |
| `album/<time>-<id>.<ext>` | Shared photo album |
| `game/scores.json` | The game's leaderboard: running totals per sign-in address (games, wins, losses, ties, points for and against, passing and defense numbers). No names. A person's row is deleted when the address comes off the invite list |
| `access/flows/<random>` | Sign-ins under way, for 15 minutes: the address and Cognito's session. The cookie holds only the random part |
| `access/asks/<hash>` | When codes were asked for, per address typed (hashed), for a day. At most 5 an hour and 10 a day, counted for every address so that a refusal says nothing about the list |
| `access/names.json` | The first and last name a person typed for themselves, per sign-in address, for the leaderboard. Optional. Dropped when the address comes off the invite list |

Coaches are the addresses in `access/admins.json`. They are always treated as invited, and a coach cannot remove themselves, so the list never empties through the site. `ADMIN_EMAILS` is an optional Worker secret (comma separated addresses, set in the Cloudflare dashboard, never in `wrangler.jsonc`) whose addresses also count as coaches. It is the way back in if the stored list is ever lost. Cognito holds only the accounts (email addresses), nothing else.

A player's id is set when the player is added and never changes, so renaming a player keeps their page, bio and photo.

A player's email address on the roster is optional and is for her own sign-in. It is sent to coaches only (`/api/players` strips it for everyone else). Saving the roster invites a new address (type `player` in `access/members.json`) and links it to her page. Taking it off the roster, or removing the player, takes it off the invite list again, unless the coach had invited that address by hand. Removing the address from the invite list clears it on the roster, so a later roster save cannot let it back in. Keep both directions when changing either list.

A guest with a `host` leaves with that host: when the parent or player is removed from the invite list (or a player's address comes off the roster), or is made a guest, the Worker removes their guests in the same save. A guest the coach adds on the invite list has no host. The guest rules are enforced in the Worker (`guest` in `src/index.js`), not just hidden on the page.

## How sign-in works

The site has its own sign-in dialog. The Worker calls Cognito's public JSON API directly; there is no hosted page and no redirect.

1. `/auth/start` with an email address. If the address is not on the invite list and not an admin, nothing is sent. Nobody may be able to tell the difference: the Worker answers before it looks anything up (the work runs in `ctx.waitUntil`), the cookie is a random number for everyone, and Cognito's refusals are only logged. In `/auth/verify` every wrong code gets the same answer after the same time, until the right code has been typed. Keep it that way when adding an error message.
2. First time for an address: `SignUp` with a random throwaway password nobody ever sees (Cognito requires one), which emails a 6-digit confirmation code. Then `ConfirmSignUp` and `InitiateAuth` with the returned session.
3. Later sign-ins: `ForgotPassword` emails a 6-digit recovery code. `ConfirmForgotPassword` sets a new throwaway password, then `InitiateAuth` signs in with it.
4. Fallback only, and only after a right 6-digit code: Cognito's `EMAIL_OTP` challenge, which is 8 digits. `/auth/start` never uses it. When Cognito refuses a recovery code (for example too many requests in an hour) the Worker can't know whether the account is a half signed-up one with a stranger's password, and an 8-digit code would let that password stand.
5. Tokens go into `__Host-` cookies (`HttpOnly; Secure; SameSite=Lax`). The ID token is verified on every request against the pool's JWKS (signature, issuer, audience, `token_use`, expiry, verified email). The refresh token lasts 180 days.
6. Holds. As long as the open app client exists (see "Lock sign-up to the site" in DEPLOY.md), a stranger can start a sign-up for an invited address before its owner's first visit and choose that account's password. The Worker never trusts an account it finds half signed-up: it writes `closed` to `access/holds/<email>`, and while that stands no session for the address is accepted. After the person has typed the confirmation code and then a recovery code (which replaces the password), the hold becomes a time, and only sessions that began at or after it are accepted. `/auth/start` recognises such an account by `ForgotPassword` answering `InvalidParameterException`, and then sends `ResendConfirmationCode`. This is also the path for someone who asked for their first code and did not type it within 15 minutes (the life of the flow cookie). Do not remove the `auth_time` check or let the 8-digit fallback open a hold.

A valid Cognito account is not enough to see anything. The Worker also checks the invite list on every request, so removing an address takes effect at once.

## How the chatbot works

`POST /api/chat` builds a system prompt from today's date in Pacific time, `public/schedule.js`, `src/rules.js` and the team notes, then calls Workers AI. When a signed-in member tells it something to remember, change or forget, the model answers with a `[[SAVE: ...]]`, `[[REPLACE n: ...]]` or `[[DELETE n]]` marker. The Worker turns that into a proposal, the page shows a confirm card, and only the member's confirmation (`POST /api/kb`) writes to R2. Visitors who are not members can ask but cannot change anything.

## How the game works

"Rams Drive" at `/play` teaches how the league plays flag football and how to choose a route. The rules and the play are in `engine.js` (in yards, no page code); the other files only show it. The owner asked for all of this, so keep it when changing the game:

- **The league's own field and rules, not adult ones** (NFL FLAG 5 on 5, girls 6th to 8th grade; `src/rules.js` has the digest): 30 by 70 yards with two 10-yard end zones, start on your own 5, four downs to cross midfield and then three plays to score, no-run zones, rusher 7 yards back, 7 seconds to throw, touchdown 6, extra point 1 from the 5 or 2 from the 10, safety 2. The numbers are in `FIELD` and `RULES` in `engine.js` and a test pins them.
- **The field runs up and down the screen**, with the player's own team at the bottom looking up the field, on offense and on defense, the way she stands on a real field. The picture is drawn as seen from behind and above her team (`view.js` turns the engine's flat yards into that view and turns a tap back into a spot on the grass).
- **It has to be easy on a phone** (the owner could not tell how to pass on his, and found the players too small to tap). So: **the player's own character plays by herself, and the player taps** (see the next point); big name buttons under the field to pick a route; one big Target button in the top right corner of the field; one line of help on the field while Tips are on; and "Show me how", a hands-on practice with Coach (see below), offered before the first game.
- **Nobody steers. Your players go to the right place by themselves, and you tap the field.** The owner asked for this after playing: Auto QB always on with no setting, his own player moving automatically, and tapping as the one thing to do during a play ("the more boost there is, the faster and more aggressive my player"). So the quarterback dodges the rusher and throws by herself (to the target if there is one, otherwise to whoever is open; the routes the player picked decide whether anyone is), the girl who catches it runs and dodges by herself, and on defense the player's safety or rusher does her job by herself. There is no Auto QB switch and no press-and-hold steering on the field: a finger on the field fills the boost bar, so it cannot also be a place to run to. Two extras stay because they clash with nothing: after the snap a tap on a name under the field throws to her right away, and on a computer the keys 1 to 4 throw and the arrow keys move the player's own character by hand (the engine's `input.qb`, `input.steer` and `input.move`; let go and she is on her own again). `createGame({ auto: false })` still exists, for the tests only.
- **Music and sound effects**, original and made in the browser, with a Sound switch in the game's Menu.
- **A whole game:** three drives a side against the "Visitors" (the computer). On offense the player is the quarterback: she picks a plan, each receiver's route and a target, snaps, and taps the field. On defense she picks safety or rusher and a plan, and taps the field.
- **Anyone can play.** The home page's Rams Drive section, just under the top, has a gameplay picture (`public/drive-shot.jpg`, a screenshot of the game with made-up players and no names; take a new one when the controls change) and a Play button for everyone. Someone who is not signed in as a team member plays with made-up, ordinary first and last names (`madeUpRoster()` in `engine.js`, a new team each visit), sees no leaderboard in the game, and saves nothing. Never let real names reach a visitor: the roster stays behind `/api/players`.
- **"Show me how" is a guided practice, not a page of rules** (the owner: nobody reads a wall of text). Play a game and Show me how are the first two things on the start screen, above the player picker (the owner found them too far down), and the first game on a phone offers the practice. It is the real game with Coach in a speech bubble telling you each tap: the play stops until you do it (`hold`), an arrow over a button or a "Tap here!" ring on the field shows where, and every other tap is ignored (a tap on the field while the ball is live always counts: it fills the boost bar). Four plays: pick a route, open the Target button and pick a target, snap, and tap the field while she runs; the team plan, tapping from the snap; Fire Pass and Turbo; then defense, where a few taps fill the bar for a team boost, and Flag Dash. A step that points at the Target button has `low`, which moves Coach's words down the field so that they do not cover it. The owner wants the practice kept up to date: a new control gets a step here. The steps are `GUIDE` in `main.js`; the Visitors' defense is set by hand, they have no special moves, everybody is average, the level is always Normal, and nothing is saved. Keep it in step with the controls: before the snap a tap on a name picks her route, and the Target button in the corner of the field (or a tap on the player on the field) gives her the star; while the ball is live a tap anywhere on the field fills the boost bar.
- **The players are the team's roster** for signed-in members, fetched from `/api/players`. No names are in the code.
- **You pick your five and can substitute.** The start screen has "Your five": the five spots drawn the way the team lines up (three receivers and the center on the line, the quarterback behind), and under them the whole roster. The owner found it unsatisfying when rows moved as he picked, so the roster stays in roster order and a picked player only lights up and shows her spot. Tap a spot and then a player to put her there, or a second spot to swap the two; tap a player with no spot chosen to add her to the first empty spot or take her off. Always one quarterback (who you play as, never empty), one center and three receivers; empty spots are filled by chance at kick-off, and "Pick for me" fills them all. Between plays the Subs button brings someone in off the bench or swaps two spots, the quarterback's too (`substitute()` and `swapSpots()` in `engine.js`). The five stay as you left them for the whole game.
- **Abilities, but nobody is rated.** The owner asked for players who differ: Speed, Arm (throwing), Hands (catching) and Defense, each 1 to 5. To keep the site's no-stats rule for real players, abilities are dealt by chance for every game (`dealAbilities()`), always add up to the same total, are never stored or sent to the server, and never come from the roster. So nobody is "the slow one": it changes every game. The Visitors are all average. If the owner ever wants fixed abilities for real players, that is a decision for him and the families, not a code change to slip in. Each ability has its own colour wherever its bar is shown (the owner found four gold bars hard to tell apart): Speed green, Arm gold, Hands pink, Defense blue (`.ab-speed` and the rest in `play.html`). The four were checked against each other for colour-blind readers, and every bar keeps its letters (SPD, ARM, HND, DEF), so colour is never the only clue.
- **Reading the defense is the lesson.** Each defender is up close or backed off, and inside, outside or straight across from her receiver. Backed off means throw short; up close means run past her or cut away from her side. `goodRoutes()` says which routes beat a look, the route picker shows it as "Coach's pick" while Tips are on, and a test checks that the simulation agrees with every piece of that advice. If you change speeds, routes or coverage, run that test.
- **Special moves** are the video-game part (owner's idea, his own designs, not copied from any game): Fire Pass, Pump Fake and Turbo on offense; Flag Dash, Freeze and Eagle Eye on defense. Each team has each once a game. They are meant to feel like superpowers, not small boosts (the owner's words: "Superman"): Turbo is 3 seconds of almost double speed and nobody can pull her flag (a defender who reaches her is knocked down for a moment, `stun`); a Fire Pass can't be intercepted or knocked down, flies a third further than a normal throw, and its blast knocks down the defenders near the catch; Pump Fake and Freeze last 2 seconds and Pump Fake stops the rusher too; Flag Dash is 2.4 times the speed and 2.5 times the reach for 1.5 seconds; Eagle Eye shows the target and the whole defense jumps the throw. The numbers are `FX` and `BOOST` in `engine.js`, and a test pins what each move must do. The owner wants them loud: when either team uses one, the play stops for about a second for a comic panel (`cutIn` in `view.js`: the player close up, the move's name on a starburst, a sting from `sound.js`), then the move goes off with its own sound and screen-wide effect. `main.js` holds the game still while `view.cutting` is true. The buttons sit over the bottom of the field; one that can be used right now glows gold and pulses, and until somebody has used one on that phone a gold label says to tap a glowing button. Keep both: without them new players did not find the moves.
- **No throw goes the length of the field.** The owner saw the Visitors throw a ball out of the picture for a touchdown and called it a glitch. An average arm reaches 24 yards (`MAX_THROW`, 3 more or fewer for each point of Arm) and a Fire Pass a third further; a ball thrown at a receiver beyond that comes down short of her, incomplete. A quarterback on her own (the Visitors', and Auto QB) only throws to a receiver she can reach, and with nobody to throw to she throws the ball away out of bounds: the down is used, it can't be intercepted. On defense the picture steps back when a pass goes over your head, so that where it comes down is always on the screen.
- **Boost: tap the field again and again, fill one bar, and the whole team gets it** (the owner: "tap tap tap", for offense and defense, because defense felt hard). It began as a round Boost button on the field. The owner did not find it on his phone and it covered the play in the screenshots, and since nobody steers any more he asked for the whole field to be the button. So while the ball is live every tap anywhere on the playing area counts, each finger on its own (`boost()` in `main.js`; Space bar or a click on a computer). Do not bring a button back, and do not give a finger on the field a second meaning during a play. The first version had two levels: every tap also made the player's own character a little faster ("pep"), and the bar turned from green to yellow when the team boost came on. The owner found that confusing and asked for **one level**: everybody plays at her normal speed until the bar is full, then there is a clear "everyone gets a boost" moment and the team speeds up. So a tap fills the team's boost bar at the left of the field and does nothing else (`hustle()` in `engine.js`); the bar is one colour from empty to full, and what is in it carries over from play to play. The tap that fills it sets off the team boost for 4 seconds (`HUSTLE`): on offense the receivers and whoever has the ball are 1.3 times faster; on defense every one of your defenders is 1.3 times faster, reaches further for the flag and gets a hand on more passes. Then the bar starts again from empty. The moment itself must be impossible to miss (`teamBoost()` in `main.js`, `boostPop()` in `view.js`): the play holds still for about half a second, the screen flashes, TEAM BOOST! bangs onto a green starburst with EVERYONE IS FASTER under it, and a ring bursts from under each of your players; for as long as it lasts they all stand in a green glow with two arrows over their heads, the edges of the screen glow, the bar glows and runs back down, and the panel under the field says Team boost. Nobody glows before the bar is full, because nobody is faster yet. The owner also asked for a visible tap effect: a ring pops where the finger landed, the bar jumps and the note climbs with it. Keep them. The Visitors have no boost. Your own defender is no longer slower when left alone (that was part of pep). The numbers are tuned with whole games played hands-off on Normal: with no taps at all you win about 3 games in 10, tapping a few times a second about 7, tapping as fast as you can about 9, and a test checks that tapping helps on both sides of the ball. If you change `HUSTLE`, `LEVELS`, speeds or coverage, run it.
- **Three levels: Easy, Normal, Hard** (the owner asked for them). The picker is on the start screen, under Play a game and Show me how, and on the final score; the choice is kept on the phone (`rams-drive-level`) and the Menu says which level a game is on. A level changes two things (`LEVELS` in `engine.js`). The Visitors: they are all alike, and their abilities are average on Normal, lower on Easy and higher on Hard, so on Hard they are quicker, cover tighter, catch more and throw further, and they are keener to use their special moves (half as keen on Easy). And the boost bar: 18 taps fill it on Easy, 24 on Normal, 32 on Hard. Nothing about your own players changes. Tuned with the same hands-off games: tapping a few times a second you win about 19 games in 20 on Easy, 7 in 10 on Normal and 4 or 5 in 10 on Hard; hands off, about 6, 3 and 1 or 2 in 10. A test checks the order. Every level counts the same on the leaderboard, and the level is not sent to the Worker; whether Easy wins should count for less is a decision for the owner.
- **A target for the quarterback, easy to find and easy to tap.** The owner found the first version, a button inside the route picker, hidden. The second had a small Target box under every receiver's name button; on his phone it was hard to hit, and taps meant for it landed on the name button above it and opened the route picker. Now there is **one big Target button in the top right corner of the field** (his suggestion), well away from the name buttons. It says who the target is; a tap opens a list with the four receivers in the order they line up, each as big as her name button and in her own colour, and "Nobody: throw to whoever gets open" (`targetHtml()` and `onTarget()` in `main.js`). A tap beside the list shuts it. Making the boxes under the names bigger was the other option, and it was turned down: they would still sit right against the name buttons, and a small phone has no height to spare for them. Do not put a target control back next to the name buttons. A tap on the player herself on the field still gives her the star, and the route picker still has "Throw to her". The target's name button gets a star and a gold edge, and on the field she gets a second, pulsing gold ring, a star and the word TARGET, and a dotted line from the quarterback. The quarterback throws to her by herself as soon as she has made her cut. The target stays until it is taken off (`setTarget()`). She does not force the ball to a target with a defender all over her (`TUNE.target`, yards of space): play-testing showed a starred receiver left on for a whole game threw interception after interception. Then she looks for somebody else.
- **The team plan: Safe, Balanced or Bold**, on top of the routes picked one by one. One row of three buttons above the name buttons, with its own setting for offense and for defense (`STYLES` and `setStyle()`). The owner could not tell which one was chosen, so the chosen plan is gold with a tick, lifted and glowing, and the other two are dark: keep the difference that big. On offense a plan hands out all four routes at once (short and sure, a mix, or everybody deep; any one route can still be changed afterwards) and sets how picky Auto QB is; on Safe she throws the ball away sooner than into a crowd. On defense it is where your teammates line up: backed off, as called, or up close. The three are tuned so that none is simply the best: Safe is caught most often and almost never intercepted but gains least, Bold gains most and is intercepted most, and a test checks that order. Balanced is the game as it was before plans, so a player who never touches the row loses nothing.
- **Leaderboard:** most wins, then points difference, then completion rate. The owner asked for everyone who is signed in to be on it: coaches, parents, players and guests. Only a visitor who is not signed in plays without a result being saved. (Guests were left off at first; do not bring that back.) The name on a row is, in this order: the first and last name that person typed for themselves (optional, `src/names.js`, "Your name" under the board on the home page, linked from the game's start screen), a player's name on the roster if her own address is there, otherwise the part of the email address before the @. The owner chose that last one, so signed-in people do see the start of each other's addresses. Names are put together on every read and nothing is stored with the scores. The home page shows the board inside the Rams Drive section, under its Play button (top 5 with "Show all"; most wins, or top scorers by points; no second Play button there). Signed-in members get it with names from `/api/game`. Everyone else gets `/api/board`: the same rows, numbers only, each shown as "Rams player". Never add names to `/api/board`, typed ones included.
- **A phone that has had the game open for days still gets the new version.** The game is one page that never reloads by itself, and after a deploy the owner once tested without seeing what had changed. `freshen()` in `main.js` notes each game file's ETag when the page loads and asks again (a `HEAD` request) whenever the start screen comes up or the page comes back from the background with the start screen showing; if a file has changed, the page reloads. Never during a game, and at most once a minute. If the server sends no ETag it does nothing.
- The game runs in the browser, so a result is what the browser sends. The Worker checks it is possible and rate limits it. That is enough for a team's own board, and it is not cheat-proof.
- Look: detailed pixel art drawn in code (no image files), the site's blue and gold, grown-up. The owner asked for richer art in the style of an arcade flag football game he likes; the art here is original, so do not copy another game's characters or pictures. Home team dark jerseys, Visitors light, as the league's rules say. The person playing picks her own player's hair and skin tone on the start screen; everyone else's look is shuffled each game and never comes from the roster.

To try it without Cloudflare or AWS: a small `node:http` server that hands each request to the Worker's `fetch()` with `makeEnv()` and `fakeCognito()` from `test/helpers.mjs`, then sign in with the fake's last sent code.

## Build, test, deploy

There is no build step.

```sh
node --test test/site.test.mjs          # all tests (site and game), no network needed
npx wrangler@4.176.0 deploy --dry-run   # checks config and bindings
cfn-lint aws/cognito.yaml               # if you change the template
```

`npx wrangler dev` runs the site locally, but sign-in needs the real Cognito pool and the chatbot needs a Cloudflare login, so most checks are done through the tests and their fakes. Add or update a test with every behaviour change.

Deploy is automatic: merge to `main` and the workflow deploys within about a minute. There is no staging site, and preview URLs are switched off on purpose.

## Steps only a human can do

AI tools working on this repo have had no AWS or Cloudflare credentials, and that is intended.

**AWS console (account owner):**
- Create or update the CloudFormation stack from `aws/cognito.yaml` (stack `thurston-rams-login`, region `us-east-1`). Any edit to that file does nothing until the owner updates the stack. Keep the `EmailCodes` parameter `on`.
- If the pool is ever recreated, copy the new `UserPoolId` output (and `ClientId`, if the open client is on) into `wrangler.jsonc`, and put the new `rams-site-server` client's id and secret in Cloudflare. Existing accounts are lost and everyone signs in again as new.
- Optional: move email sending to Amazon SES (the `SenderEmail` parameter) if Cognito's built-in sender, 50 emails a day for the whole AWS account, becomes too tight.

**Cloudflare dashboard (account owner):**
- Create or rotate the API token and set `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the GitHub environment `cloudflare-deploy`, which only `main` may use. Not as repository secrets.
- Set the Worker secrets `COGNITO_SERVER_CLIENT_ID` and `COGNITO_SERVER_CLIENT_SECRET` (steps in DEPLOY.md, "Lock sign-up to the site").
- Keep Cloudflare Access off for this Worker. It was the old login wall and would block the public pages.
- Custom domain, if wanted later (see DEPLOY.md).

**On the site, signed in as coach:**
- Edit the roster, invite or remove people and set their type, add or remove coaches, set jersey numbers and player-page editors.

**If every coach is locked out:** in the Cloudflare dashboard open the Worker's Settings, Variables and Secrets, and add a secret named `ADMIN_EMAILS` with the coach's email address.

**GitHub:**
- Merge pull requests. A merge is a production deploy.
- Create or replace the token that publishes the diagram, and keep it in the `pages-deploy` environment, which only `main` may use (secret `PAGES_DEPLOY_PAT`; steps in `docs/DIAGRAM.md`). AI tools must never be given the token's value.

## Why it is built this way

- **Cognito instead of Cloudflare Access.** The owner wanted the site public with only Squad and Photos behind sign-in, and a smoother sign-in than the Access wall in front of everything.
- **Own sign-in dialog instead of Cognito's hosted page.** The hosted page asks for a password. The owner ruled that out for everyone.
- **Recovery codes for returning users.** Cognito's email one-time code is fixed at 8 digits. The owner wants 6 digits every time, and confirmation and recovery codes are 6 digits.
- **Roster and coach list in R2, not in the code.** The repo is meant to be safe to make public, and the coach can change the roster on the site without a deploy.
- **Invite list in R2, sign-up left open in Cognito.** The Worker decides who gets a code and who gets in, so the coach manages access on the site without touching AWS.
- **Cognito's built-in email sender.** It works without Amazon SES setup and is enough for one team.
- **As few secrets as possible.** Tokens are verified with public keys, and Workers AI needs no API key. The app client's secret is in Cloudflare only; it keeps strangers from calling Cognito's sign-up themselves. Apart from that there are the two tokens in GitHub environments: the Cloudflare deploy token, and the token that publishes the diagram to the Pages repo. The second one cannot touch the site or its data.
- **Workers AI instead of a paid model API.** Free daily allowance (about 90 questions a day with the default model), nothing billed when it runs out.
- **Confirm before saving a note.** The model only proposes; a member's click writes. This keeps a confused or manipulated model from changing the notes.
- **No framework or dependencies.** The site is small and has to be easy for the next person to pick up.

## Known gaps

- The chatbot has been tested against a fake model only. Real Workers AI answers have not been reviewed by the owner yet.
- Returning sign-in resets the throwaway password. Whether that ends the same person's sessions on other devices has not been confirmed either way.
- Whether the owner has finished "Lock sign-up to the site" (DEPLOY.md) can't be seen from the repo. The code works with either app client. The locked one has been tested against the fake Cognito only.
- Cognito's built-in sender allows 50 emails a day. Amazon SES (the `SenderEmail` parameter) lifts that limit.
- Checked against the real pool on 2026-12-19: for a half signed-up account, `ForgotPassword` answers `InvalidParameterException` (that is how `/auth/start` recognises one), and `InitiateAuth` with no challenge named answers `SELECT_CHALLENGE` whatever the account's state, so it cannot be used to tell. The owner then ran the whole unfinished-account sign-in by hand on the live site (fresh code, second code, signed in), and a normal returning sign-in and an uninvited address, all as expected. Not checked on the real service: that a session begun with a stranger's password is refused after the hold opens (covered by the tests against the fake).
- The game has been played end to end in a phone-sized browser against the fakes, not yet by the owner or a player on a real phone. Its difficulty, on all three levels, is tuned with simulated players (see the whole-game tests), so expect to adjust `LEVELS`, `HUSTLE` and speeds in `engine.js` after real play.
- Schedule changes are edits to `public/schedule.js` and a deploy. There is no admin screen for the schedule.
