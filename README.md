# Thurston Rams team site

**Site:** <https://tinyurl.com/tms-rams>

<img src="docs/tms-rams-qr.svg" alt="QR code for tinyurl.com/tms-rams" width="180">

Team site for the Rams (Girls 6th–8th grade, Winter Flag 2027). The schedule and the team helper (chatbot) are public. So is Rams Drive, a flag football game, played with made-up players. The squad with player pages, the photos, and the game with our own squad and its leaderboard are for invited team families and the guests they invite (who may look and play, and nothing else), who sign in with their email address and a 6-digit emailed code (Amazon Cognito, no passwords).

- `public/` – the public site (`index.html`, `app.js`, `schedule.js` with practices and game days). No player names in here.
- `public/play.html`, `public/game/` – Rams Drive, a pixel-art flag football game on the league's field and rules, with music and sound. Anyone can play with made-up players; signed-in team members, guests too, play with the squad and get on the leaderboard (`src/game.js`), which the home page also shows, without names for visitors
- `src/index.js` – Worker: routes, security headers, photos and player pages for members
- `src/auth.js` – Cognito sign-in; `src/members.js` – the coach's invite list; `src/names.js` – the name a signed-in person typed for the leaderboard; `src/store.js` – safe changes when two people save at once; `src/images.js` – takes the place and time out of uploaded photos
- `src/chat.js` – team helper and its notes; `src/rules.js` – rules digest; `src/team.js` – roster storage (the roster itself lives in Cloudflare storage and is edited on the site)
- `aws/cognito.yaml` – CloudFormation template for the Cognito user pool
- `wrangler.jsonc` – Cloudflare setup (Worker, address, photo bucket, AI, Cognito values)
- `.github/workflows/deploy.yml` – every push to `main` deploys
- `.github/workflows/publish-diagram.yml` – publishes `docs/architecture.html` to the Pages repo when it changes on `main`
- `test/` – `node --test test/site.test.mjs` (also runs on every pull request)

- `docs/` – [ARCHITECTURE.md](docs/ARCHITECTURE.md) (diagrams) and `architecture.html` (the animated version)

Picking this repo up, as a person or an AI tool: start with [AGENTS.md](AGENTS.md).

Setup and day-to-day: [DEPLOY.md](DEPLOY.md). How it fits together: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

Architecture diagram: [wilsonkichoi.github.io/rams-architecture.html](https://wilsonkichoi.github.io/rams-architecture.html)
