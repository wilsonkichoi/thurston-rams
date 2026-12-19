# How the Rams site fits together

The browser only ever talks to the Cloudflare Worker. The Worker serves the public pages, guards everything private, and calls the other services.

An animated version of these diagrams, with the data moving step by step, is in [`architecture.html`](architecture.html). GitHub shows HTML files as code, so view it live at <https://wilsonkichoi.github.io/rams-architecture.html>.

## The parts

```mermaid
flowchart LR
  person["Browser<br/>visitor or team family"]
  inbox["Email inbox"]

  subgraph cf["Cloudflare"]
    worker["Worker<br/>src/index.js"]
    pages["Public pages<br/>public/"]
    ai["Workers AI<br/>language model"]
    r2[("Private storage (R2)<br/>photos, bios,<br/>invite list, team notes")]
  end

  subgraph aws["AWS"]
    cognito["Cognito user pool<br/>aws/cognito.yaml"]
  end

  subgraph gh["GitHub"]
    repo["Repo, main branch"]
    actions["Actions<br/>deploy.yml"]
  end

  person <-->|"every request"| worker
  worker -->|"page, script, schedule"| pages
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
| Public pages | Home, schedule, chat box. No player names. | `public/` |
| Worker | Routes every request, adds security headers, guards Squad and Photos | `src/index.js` |
| Sign-in | Email address and a 6-digit code, through Cognito | `src/auth.js`, `aws/cognito.yaml` |
| Invite list | Which email addresses may come in, and as what: parent, player or guest. Managed by the coach on the site; a parent or a player can add a few view-only guests. | `src/members.js`, stored in R2 |
| Private storage | Photos, player bios, invite list, team notes. No public address. | R2 bucket `rams-photos` |
| Team helper | Chatbot that answers from the schedule, a rules digest and team notes | `src/chat.js`, `src/rules.js`, Workers AI |
| Roster | Names and grades, plus an optional email address per player for her own sign-in (sent to coaches only). Edited by the coach on the site. Only sent to signed-in, invited members. | R2 `team/roster.json` |
| Game | Rams Drive, a flag football game on the league's field and rules. Runs in the browser and is public: visitors play with made-up names; signed-in, invited members get the roster's players and a leaderboard. | `public/play.html`, `public/game/`, `src/game.js`, scores in R2 `game/scores.json` |
| Deploy | Every push to `main` publishes the site | `.github/workflows/deploy.yml` |

## Signing in

```mermaid
sequenceDiagram
  actor P as Person
  participant W as Worker
  participant S as Storage (R2)
  participant C as Cognito
  P->>W: email address
  W->>S: is this address on the invite list?
  alt not invited
    W-->>P: "if you're on the list, a code is on its way" (no email sent)
  else invited
    W->>C: send a code (sign-up code the first time, recovery code after)
    C-->>P: email with a 6-digit code
    P->>W: the code
    W->>C: check the code
    C-->>W: signed tokens for that email address
    W-->>P: sign-in cookies (HttpOnly, about six months)
  end
```

Cognito proves who owns an email address. The invite list decides who gets in. Nobody ever chooses or types a password.

One case differs. Cognito insists that every account has a password, so the site gives each one a random throwaway that nobody sees. Sign-up at Cognito is open, so a stranger could start an account for an invited address and choose that password themselves. When the Worker finds an account that was started but never finished, it therefore asks for two codes and keeps the address on hold in between:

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

The model never sees the roster and can't save anything itself. A note is only stored after a member presses Save.
