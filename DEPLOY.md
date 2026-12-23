# Rams team site: how it goes live

What is public and what isn't:

- **Public:** home, schedule, the logo, questions to the team helper (chatbot), the Rams Drive game played with made-up players, and the game's leaderboard without names.
- **Invited people only:** the Squad (roster, player pages) and Photos, the game with the team's own squad, the leaderboard with names, and changing the helper's team notes. "Invited" = signed in through Amazon Cognito **and** on the coach's Invite list. A **guest** may look at the Squad and Photos and play the game for the leaderboard, and nothing else (see "User types" below).

## Cloudflare (already done)

1. **API token.** Cloudflare > My Profile > API Tokens > Create Token > template **Edit Cloudflare Workers**. Account resources: only your account.
2. **Where GitHub keeps the token.** Repo > Settings > Environments > `cloudflare-deploy`, with "Deployment branches and tags" set to **Selected branches and tags** and only `main` in the list. Its environment secrets are `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Do not keep copies under Secrets and variables > Actions: a workflow on any branch could read those. Every push to `main` deploys. The workflow creates the Worker and the photo bucket.
3. **Address.** `https://thurston-rams.42init.workers.dev` (or a custom domain later, see the end).

## Sign-in with Amazon Cognito (once)

People sign in on the site itself: email address, then a one-time code sent by email. Nobody chooses a password, and there is no Amazon page to visit.

1. In the AWS console open **CloudFormation > Create stack > With new resources** (to change an existing stack: select it, **Update**, **Replace existing template**).
2. Upload `aws/cognito.yaml` from this repo. Stack name: `thurston-rams-login`. Leave the parameters as they are.
3. Open the stack's **Outputs** tab and copy the two values into `wrangler.jsonc`: `UserPoolId` goes in `COGNITO_POOL_ID`, `ClientId` in `COGNITO_CLIENT_ID`. Neither is a secret. Commit and push.
4. Cloudflare Access must be off for the Worker (Workers & Pages > `thurston-rams` > Settings > Domains & Routes), or the public hits the old wall.
5. **Test** in a private window: the schedule and the game load without signing in; Squad and Photos show "Team families only"; **Sign in** with your coach address, type the code from the email, and everything opens, plus the **Coach** section (Roster and Invite list) at the bottom of the page.

### Lock sign-up to the site

The first app client has no secret, so anyone who knows its id can call Cognito with it. The template also makes a second one with a secret that only the Worker knows. To switch to it, in this order:

1. **AWS.** CloudFormation (region `us-east-1`) > stack `thurston-rams-login` > **Update** > **Replace existing template** > upload the current `aws/cognito.yaml`. Leave `OpenClient` on **on** and the other parameters as they are. The preview should only show `ServerClient` being added; if it says `UserPool` will be replaced, stop, because that would delete every account. Submit. Nothing changes for anyone yet.
2. Copy `ServerClientId` from the stack's **Outputs** tab. Then open Cognito > User pools > `thurston-rams` > **App clients** > `rams-site-server` and show the **Client secret**.
3. **Cloudflare.** Workers & Pages > `thurston-rams` > Settings > Variables and Secrets > **Add**. Add two entries of type **Secret** and deploy them together: `COGNITO_SERVER_CLIENT_ID` and `COGNITO_SERVER_CLIENT_SECRET`. Everyone, you included, is signed out once and signs in again with a code.
4. **Test.** Sign in on the site. If it doesn't work, delete the two secrets in Cloudflare: the site goes back to the first client at once.
5. **AWS again**, once a sign-in has worked: update the stack with **Use existing template** and set `OpenClient` to **off**. That deletes the first client. Until this step, the open door is still there.

The client secret goes nowhere but Cloudflare: not in the repo, an issue or a chat.

## Inviting families (day to day)

Signed in as coach, open **Coach** in the menu and go to **Invite list**. Each person is one row: press **Add user**, type the email address, pick the type, choose the players whose pages that person may edit (bio and photo), and press **Save invite list**. Tell them the site address. They press **Sign in**, enter that email address and type the code they're emailed. Only addresses on the list are ever sent a code. Removing a row and saving takes effect immediately.

**Roster.** In the same Coach section, add, rename or remove players, pick each player's grade, and press **Save roster**. Removing a player also deletes that player's bio and photo.

**Player sign-in.** To let a player sign in herself, type her email address on her roster row and save. That puts the address on the invite list and lets her edit her own page. Only coaches see it. Clear the address (or remove its row from the invite list) and save to take her access away.

**User types.** **Parent** can see everything, add photos and team notes, and invite guests. **Player** can do the same; her row appears by itself when you type her email on the roster, and she can edit her own page. **Guest** can look at the Squad and Photos, and add or change nothing there. A guest can play the game, and a guest's results go on the leaderboard like everyone else's.

**Guests.** A signed-in parent or player has a **Guests** section on the site: they type a relative's email address and that person can sign in, up to 8 guests each. You see every guest on the invite list with "Guest of" and the parent's address, and can remove any of them. Removing a parent or a player removes the guests they invited.

**Coaches.** Set a person's type to **Coach** to give them the same rights as you; set it back to take them away. You can't remove yourself. If every coach is ever locked out, add a secret named `ADMIN_EMAILS` (your email address) to the Worker in the Cloudflare dashboard under Settings > Variables and Secrets.

People stay signed in for 180 days on a device.

How it works underneath: the code is always 6 digits. The first time an address signs in, the site creates its Cognito account (with a random throwaway password nobody sees, because Cognito insists on one) and Cognito emails a 6-digit confirmation code. For later sign-ins the site asks Cognito for its 6-digit account-recovery code; typing it proves the person owns the address, and the site swaps in a new throwaway password and signs in with it. If Cognito refuses to send a code, for example after many requests in one hour, the site does not say so, because that would tell a stranger that the address is on the list. The message asks the person to try again in an hour or tell you; the reason is in the Worker's logs. Cognito's own 8-digit sign-in code is used only to finish a sign-in whose 6-digit code was already right.

One case takes two codes. If someone asks for their first code and doesn't type it within 15 minutes, their account is left half made. When they come back, the site sends a fresh confirmation code and then one recovery code. The second code is there because anyone can start a sign-up for an address directly at Cognito and so choose the account's hidden password; the recovery code replaces that password, and until it has been typed the site accepts no session for that address. If a person reports "I never get a code", look for their address in the Cognito console under Users and delete it; they can then start again.

Sign-in emails come from Cognito's built-in sender (`no-reply@verificationemail.com`, 50 emails a day for the whole AWS account). If they land in spam or the limit gets tight, set the stack's `SenderEmail` parameter to send through Amazon SES instead (needs the address confirmed and SES production access).

## Team helper (chatbot)

- Runs on Cloudflare Workers AI through the `AI` binding: no API key, and the free plan includes 10,000 "neurons" a day (roughly 90 questions with the default model). When the allowance runs out the helper says it's taking a break until midnight UTC; nothing is billed.
- It answers from the schedule (`public/schedule.js`), a rules digest (`src/rules.js`) and the **team notes**.
- **Updating what it knows:** a signed-in team member just tells it ("remember that we bring water and a mouthguard to every practice", "practice on the 6th is cancelled", "forget the note about parking"). It shows what it would save and asks to confirm. Members can review and remove notes under **Team notes** in the chat window.
- Team notes are visible to anyone who asks the helper, so no player names, phone numbers or addresses in them. The helper never sees the roster.
- Each visitor can ask 8 questions a minute.
- To change the model, edit `CHAT_MODEL` in `wrangler.jsonc`. Models that cost fewer neurons stretch the daily allowance further.

## Rams Drive (the game)

- Anyone can play at `/play`, with made-up players. Nothing a visitor does is saved. "Show me how" is a guided practice and saves nothing either.
- Everyone who is signed in (coach, parent, player or guest) plays with the team's own squad, picks their five and substitutes, and their finished games go on the leaderboard. Players' abilities in the game are dealt by chance for each game and are never stored.
- The game has three levels, Easy, Normal and Hard, chosen on its start screen. Every level counts the same on the leaderboard.
- The leaderboard is on the home page. Signed-in people see names. Everyone else sees the same rows as numbers only, each shown as "Rams player".
- The name on a row: under the board, "Add your name" lets each signed-in person type a first and last name for themselves (both optional). Without one, a player with her own email on the roster is shown by her roster name, and anyone else by the part of their email address before the @. So signed-in people see the start of each other's email addresses until a name is typed.
- There is nothing to set up or look after. The scores are one file in the private bucket (`game/scores.json`), kept per sign-in address with no names in it. To clear the board, delete that file in the Cloudflare dashboard (R2 > `rams-photos`). The typed names are a second file (`access/names.json`); a person's name and results are deleted when they come off the Invite list, and don't come back if you invite them again.

## Security notes

- The Worker runs first on every request and sets the security headers (CSP and friends). The only thing a page loads from outside the site is its fonts, from Google Fonts.
- Nothing private is in `./public`. The roster, the coach list, the invite list, bios and photos all live in the private R2 bucket (`rams-photos`, no public URL).
- Sign-in goes through the Worker to Cognito's API (email code only). The ID token is verified on every request (signature against the user pool's keys, issuer, audience, expiry, verified email) and kept in `HttpOnly; Secure; SameSite=Lax` cookies. The one secret is the app client's (see "Lock sign-up to the site"), kept in Cloudflare only.
- Asking for a code looks the same for every address, invited or not: the same answer, a cookie that is only a random number, and the same time. What a sign-in under way stands for is in the bucket (`access/flows/`), for 15 minutes.
- Asking for a code gives the same answer whether or not the address is invited, and is limited to 5 requests a minute.
- An account the site finds half signed-up is kept shut until its password has been replaced with one only the site ever knew (`access/holds/` in the bucket), so signing an invited address up directly at Cognito gets a stranger nothing.
- If the two `COGNITO_*` values are empty or wrong, nobody is signed in and the private parts stay closed.
- Changes (uploads, edits, invites, notes) must come from the site's own pages.
- Tests: `node --test test/site.test.mjs`.
- Picture of how it all connects: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Custom domain later

In `wrangler.jsonc` set `workers_dev` to false and uncomment `routes`. Nothing changes on the AWS side.
