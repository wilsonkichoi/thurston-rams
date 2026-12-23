# How the Rams site fits together

For anything about the team, the browser only ever talks to the Cloudflare Worker. The Worker serves the public pages and the game, guards everything private, and calls the other services.

The one thing the browser fetches from somewhere else is the lettering: the pages load their fonts from Google Fonts. Nothing about the team goes there.

An animated version of these diagrams, with the data moving step by step, is in [`architecture.html`](architecture.html). GitHub shows HTML files as code, so view it live at <https://wilsonkichoi.github.io/rams-architecture.html>.

## The parts

```mermaid
flowchart LR
  person["Browser<br/>visitor or team family"]
  inbox["Email inbox"]
  fonts["Google Fonts<br/>lettering only"]

  subgraph cf["Cloudflare"]
    worker["Worker<br/>src/index.js"]
    pages["Public pages and the game<br/>public/"]
    ai["Workers AI<br/>language model"]
    r2[("Private storage (R2)<br/>photos, roster, bios,<br/>invite list, team notes,<br/>game scores")]
  end

  subgraph aws["AWS"]
    cognito["Cognito user pool<br/>aws/cognito.yaml"]
  end

  subgraph gh["GitHub"]
    repo["Repo, main branch"]
    actions["Actions<br/>deploy.yml, test.yml"]
  end

  person <-->|"every request"| worker
  person -.->|"fonts"| fonts
  worker -->|"pages, scripts, schedule, game"| pages
  worker <-->|"read and write"| r2
  worker <-->|"question in, answer out"| ai
  worker <-->|"send code, check code,<br/>verify tokens"| cognito
  cognito -.->|"6-digit code by email"| inbox
  inbox -.-> person
  repo --> actions
  actions -.->|"wrangler deploy"| worker
```

| Part | What it does | Where |
|---|---|---|
| Public pages | Home, schedule, chat box, the game and its leaderboard without names. No player names. Fonts come from Google Fonts. | `public/` |
| Worker | Routes every request, adds security headers, guards Squad, Photos and everything else that is for invited people | `src/index.js` |
| Sign-in | Email address and a 6-digit code, through Cognito | `src/auth.js`, `aws/cognito.yaml` |
| Invite list | Which email addresses may come in, and as what: parent, player or guest. Managed by the coach on the site; a parent or a player can add a few view-only guests. | `src/members.js`, stored in R2 |
| Private storage | Photos, the roster, player bios, the invite list and coach list, team notes, the game's scores and the names people typed for its leaderboard. No public address. The full list is in [`AGENTS.md`](../AGENTS.md) under "Where the data lives". | R2 bucket `rams-photos` |
| Team helper | Chatbot that answers from the schedule, a rules digest and team notes | `src/chat.js`, `src/rules.js`, Workers AI |
| Roster | Names and grades, plus an optional email address per player for her own sign-in (sent to coaches only). Edited by the coach on the site. Only sent to signed-in, invited members. | R2 `team/roster.json` |
| Game | Rams Drive, a flag football game on the league's field and rules. Runs in the browser and is public: visitors play with made-up names; signed-in, invited members, guests too, get the roster's players and save their results. The leaderboard is on the home page: with names for signed-in members, numbers only for everyone else. A signed-in person may type a first and last name for their own row. | `public/play.html`, `public/game/`, `src/game.js`, `src/names.js`, scores in R2 `game/scores.json`, typed names in R2 `access/names.json` |
| Deploy | Every push to `main` publishes the site. The Cloudflare token is in a GitHub environment only `main` may use. | `.github/workflows/deploy.yml` |
| Tests | Run on every pull request and on every push to `main`. The deploy does not wait for them, so check they passed on the pull request before merging. | `.github/workflows/test.yml`, `test/` |

## Signing in

```mermaid
sequenceDiagram
  actor P as Person
  participant W as Worker
  participant S as Storage (R2)
  participant C as Cognito
  P->>W: email address
  W-->>P: "if you're on the list, a code is on its way" (the same for everyone)
  W->>S: is this address on the invite list?
  opt invited
    W->>C: send a code (sign-up code the first time, recovery code after)
    C-->>P: email with a 6-digit code
    P->>W: the code
    W->>C: check the code
    C-->>W: signed tokens for that email address
    W-->>P: sign-in cookies (HttpOnly, about six months)
  end
```

Cognito proves who owns an email address. The invite list decides who gets in. Nobody ever chooses or types a password.

One case differs. Cognito insists that every account has a password, so the site gives each one a random throwaway that nobody sees. Until sign-up is locked to the site (see `DEPLOY.md`), anyone can call it at Cognito, so a stranger could start an account for an invited address and choose that password themselves. When the Worker finds an account that was started but never finished, it therefore asks for two codes and keeps the address on hold in between:

```mermaid
sequenceDiagram
  actor P as Person
  participant W as Worker
  participant S as Storage (R2)
  participant C as Cognito
  P->>W: email address
  W->>C: send a recovery code
  C-->>W: refused, because this account was never confirmed
  W->>S: put the address on hold (no session counts)
  W->>C: send a fresh confirmation code
  C-->>P: email with a 6-digit code
  P->>W: the code
  W->>C: confirm the account, then send a recovery code
  C-->>P: email with a second 6-digit code
  P->>W: the second code
  W->>C: replace the password with a new throwaway, sign in
  W->>S: open the hold from this moment on
  W-->>P: sign-in cookies
```

Sessions that began before the hold opened are refused, so a password chosen by a stranger is worth nothing.

## Opening Squad or Photos

```mermaid
sequenceDiagram
  actor P as Team family
  participant W as Worker
  participant C as Cognito public keys
  participant S as Storage (R2)
  P->>W: request, with the sign-in cookie
  W->>C: was this token signed by our user pool? (keys are cached)
  W->>S: is the address still on the invite list, and not on hold?
  S-->>W: yes, plus bios and photos
  W-->>P: roster, bios, photos
```

These checks run on every request, so removing someone from the invite list locks them out straight away.

## Asking and teaching the team helper

```mermaid
sequenceDiagram
  actor P as Anyone
  participant W as Worker
  participant S as Storage (R2)
  participant A as Workers AI
  P->>W: "When is the next game?"
  W->>S: load team notes
  W->>A: today's date, schedule, rules digest, team notes, question
  A-->>W: short answer
  W-->>P: answer
  Note over P,A: A signed-in member can also say "remember that…"
  A-->>W: answer plus a suggested note
  W-->>P: "Save this to the team notes?"
  P->>W: Save
  W->>S: write the note
```

The model never sees the roster and can't save anything itself. A note is only stored after a member presses Save. Guests can ask, but can't change the notes.

## Playing Rams Drive

The game runs in the browser. The Worker only hands out the game's files, the squad for people who are allowed to see it, and the leaderboard.

```mermaid
sequenceDiagram
  actor P as Anyone
  participant W as Worker
  participant S as Storage (R2)
  P->>W: open /play
  W-->>P: the game's page and scripts (no names in them)
  alt visitor, not signed in as a team member
    Note over P: plays with made-up names, nothing is saved
  else signed-in, invited member
    P->>W: who is on the squad? (with the sign-in cookie)
    W->>S: still invited? then read the roster
    W-->>P: the squad
    Note over P: plays with the real squad
    P->>W: the finished game's result
    W->>S: add it to this person's totals (a guest's too)
  end
```

Players' abilities in the game (Speed, Arm, Hands, Defense) are dealt by chance in the browser for each game. They never come from the roster and are never sent to the Worker or stored. "Show me how", the guided practice, saves nothing either.

The Worker checks that a result is one a real game can produce and takes at most one a minute per person. The game runs in the browser, so this is enough for a team's own board and is not cheat-proof.

## The leaderboard on the home page

```mermaid
sequenceDiagram
  actor P as Anyone
  participant W as Worker
  participant S as Storage (R2)
  P->>W: show the leaderboard
  W->>S: read the totals (kept per sign-in address, no names)
  alt signed-in, invited member
    W->>S: read the roster, the invite list and the typed names
    W-->>P: the board with names, worked out on the spot
  else everyone else
    W-->>P: the same rows, numbers only (each shows as "Rams player")
  end
```

Names are never stored with the scores. They are put together on every read, so a renamed or removed player, or someone taken off the invite list, is right at once. A row's name is the first and last name that person typed for themselves (optional, for every signed-in person, kept in `access/names.json`), or a player's roster name, or the part of the email address before the @.
