# Guidelines for the animated diagram

Read this before changing [`architecture.html`](architecture.html). The picture was built by an AI coding tool following the rules below. They are written down here so the next person or tool can change it without guessing.

**Update the diagram only when the owner asks for it.** It is not part of every change, and an ordinary code change does not need a diagram update. When you are asked, check it against the code first (see "Keeping it accurate").

## What it is

- One self-contained HTML file: inline CSS, inline script, inline SVG. No dependencies, no build step, no network requests.
- It is not served by the Worker, so the site's CSP does not apply to it. That is why inline script is fine here and nowhere in `public/`.
- A published copy lives at <https://wilsonkichoi.github.io/rams-architecture.html> (repo `wilsonkichoi/wilsonkichoi.github.io`, file `rams-architecture.html`). Do not edit that copy or copy the file over by hand. See "How the published copy is kept up to date".
- [`ARCHITECTURE.md`](ARCHITECTURE.md) tells the same story in static Mermaid diagrams with more detail. The two must not contradict each other.

## How the published copy is kept up to date

The file in this repo is the only one to edit. A GitHub Action here, [`.github/workflows/publish-diagram.yml`](../.github/workflows/publish-diagram.yml), pushes it to the Pages repo:

- It runs when a push to `main` changes `docs/architecture.html`, and from the "Run workflow" button on this repo's Actions tab. Nothing runs on a schedule.
- It copies the file unchanged to `rams-architecture.html` in `wilsonkichoi/wilsonkichoi.github.io` and pushes only if the file differs. GitHub Pages then publishes it within a minute or two.
- It refuses to publish a missing or empty file, and the run fails instead.
- Anything edited directly in the Pages copy is overwritten by the next run.

Writing to another repo needs a token. This is the one secret the diagram needs, and it is kept out of the repo:

- The token is a GitHub fine-grained personal access token, limited to the `wilsonkichoi.github.io` repository, with "Contents: Read and write" and nothing else.
- It is stored as the secret `PAGES_DEPLOY_PAT` in a GitHub environment named `pages-deploy`, not as a plain repository secret. The environment allows the `main` branch only, so a workflow on any other branch cannot read the token. Keep it that way: do not move the token to a repository secret, and do not add other branches to the environment.
- Setting it up is a job for the owner (see "Steps only a human can do" in [`AGENTS.md`](../AGENTS.md)): repo Settings > Environments > New environment `pages-deploy` > Deployment branches and tags: "Selected branches and tags", add `main` > Environment secrets: add `PAGES_DEPLOY_PAT`.
- When the token expires, the run fails with a red mark on the Actions tab and the published page stops following this file. Make a new token with the same limits and replace the secret.

## The idea

**One fixed picture, several stories.** The picture is the map of the system and never changes between stories. A story ("flow") is something a person does on the site. Picking a flow lights up its route, a gold dot travels one line per step, and the list on the right says in plain words what happens at each step.

The main point the picture makes: **for anything about the team, the browser only ever talks to the Worker, and everything private sits behind it.** Every line from the browser goes to the Worker. Do not draw a line from the browser to storage, the model or Cognito.

The reader is a parent or a coach, not an engineer. Flows are named after what a person does ("Sign in", "Ask the helper", "Play Rams Drive"), not after components.

## Layout

The SVG canvas is `viewBox="0 0 860 560"`. All positions are hand-placed numbers in that space.

| Area | Where | What |
| --- | --- | --- |
| People | Left column | Browser (middle), Email inbox (top) |
| Cloudflare zone | Centre | Worker in the middle, Public pages and Workers AI above it, Private storage (R2) below |
| AWS zone | Right | Cognito, Public keys |
| GitHub zone | Bottom | Repo (main), Actions deploy |

- **Zones** are dashed, tinted rectangles with a small upper-case label. A zone means "who runs this". They are written directly in the SVG markup.
- **Boxes** are rounded rectangles with a bold title and one or two short grey lines under it. The Worker sits in the centre because everything passes through it.
- **Lines** are solid for a call the Worker makes or answers, and dashed for anything that happens outside a request to the Worker (the email being delivered, the person reading it, the deploy).
- Keep lines from crossing boxes. Curves are used only where a straight line would cross something.

## The three lists in the script

Everything that changes lives in three lists at the top of the script. The drawing and animation code below them rarely needs touching.

- `NODES`: one entry per box: `x`, `y`, `w`, `h`, title `t`, sub-lines `s` and `s2`.
- `EDGES`: one entry per line: `[id, SVG path, dashed?]`. Draw the path from the caller to the one being called.
- `FLOWS`: one entry per story: `id`, `name` (the button), `note` (one line under the title: who may do this, or a limit), and `steps`.

A step is `[F(edge, label, dir), caption, [boxes to highlight]]`.

- One line per step. `dir` of `-1` sends the dot backwards along the line, which is how a reply is shown.
- `label` rides with the dot. Keep it under about 18 characters, because its pill width is estimated from the character count.
- `caption` is one or two plain sentences: what happens, and where it matters, why it is safe.
- A new step should reuse an existing line. Add a line only when two boxes that never talked now do.
- A new box needs free space on the canvas, and matching updates to the SVG `aria-label`, the cards under the diagram, and `ARCHITECTURE.md`.

## Colours

| Colour | Meaning |
| --- | --- |
| Team blue `--blue` | Part of the chosen flow |
| Team gold `--gold` | Happening right now: the current line, boxes, step and the dot |
| Deep navy `--deep` | The label pill and the dot's outline |
| Orange, green, grey tints | Cloudflare, AWS and GitHub zones |
| Neutral card and line colours | Everything else |

Boxes and lines outside the chosen flow are faded. Do not use colour for anything else, and do not add a legend: the lead sentence explains the gold dot.

Light and dark mode both work through `light-dark()`. Any new colour needs both values. Check both modes.

## Animation

- Plain `requestAnimationFrame`, no library. The dot takes `MOVE` (1.7 s) to cross a line, then rests for `REST` (1.5 s) so the caption can be read, then the next step starts. A flow loops.
- Pause/Play and Next step are always there. Clicking a step pauses and jumps to it.
- With "reduce motion" switched on in the system, nothing plays by itself and the dot sits in the middle of the current line.
- The arrowhead appears only on the current line, pointing the way the dot travels.

## Screen sizes

- Wide screens: diagram on the left, steps panel (320px) on the right. At 900px and under, the panel moves below. **The owner has approved the desktop look. Leave it alone unless asked.**
- Over 700px wide, the diagram never shrinks below 640px and scrolls sideways inside its frame if it has to.
- At 700px and under (phones), the whole diagram scales to the screen width and the person pinches to zoom in. So never add `user-scalable=no` or `maximum-scale` to the viewport tag, and never set a `touch-action` that blocks pinching.

## Wording and privacy

- Plain words, short sentences, no jargon where a plain word exists. Technical names appear only where a maintainer needs them (file paths in the cards, "GET /" on a label).
- The hard rules in [`AGENTS.md`](../AGENTS.md) apply: no names of players or families, no email addresses, nothing from the roster. Example questions and notes must be generic.

## Keeping it accurate

When asked to update the diagram, compare each flow with the code it describes:

| Flow | Check against |
| --- | --- |
| Open the site | `src/index.js` (static files, headers) |
| Sign in | `src/auth.js`, `src/members.js` |
| Open Squad or Photos | `src/index.js`, `src/auth.js` (token check), `src/members.js` |
| Ask the helper, Teach the helper | `src/chat.js`, rate limits in `wrangler.jsonc` |
| Play Rams Drive | `public/play.js`, `start()` in `public/game/main.js`, `/api/players` in `src/index.js` |
| Leaderboard | `src/game.js`, `src/names.js`, `/api/game` and `/api/board` in `src/index.js`, `loadBoard` in `public/app.js` |
| Publish a change | `.github/workflows/deploy.yml` |

The diagram simplifies on purpose. Keep these simplifications unless asked otherwise:

- "Sign in" shows the normal case only. The two-code path for an unfinished account, and the hold, are in `ARCHITECTURE.md`.
- "Public keys" is drawn as its own box. It is the Cognito pool's key list, which the Worker fetches once and remembers.
- "Open the site" leaves out the page's small "am I signed in?" request (`/api/me`).
- The storage box names the main things it holds, not every file. The full list is in `AGENTS.md` under "Where the data lives".
- Google Fonts, where the pages get their lettering, has no box. It is named in the "Public pages" card under the diagram and in `ARCHITECTURE.md`. Nothing about the team goes there.
- "Play Rams Drive" shows a visitor and a signed-in member one after the other. It leaves out the game's own "am I signed in?" request (`/api/me`), and that a signed-in member's game also reads the leaderboard.
- "Leaderboard" shows one reply for both kinds of reader. The Worker answers a signed-in member on `/api/game` (with names) and everyone else on `/api/board` (numbers only).
- The tests workflow (`test.yml`) has no box. "Publish a change" mentions it in words.
- The coach's own screens (Roster, Invite list) and a parent's Guests have no flow.

## Checking a change

No automated test covers this file. Open it in a browser and:

1. Click through every flow and every step. Each dot should start and stop at a box edge, and no label should be cut off.
2. Look at it on a wide screen and at phone width (about 390px), in light and dark mode. On the phone the whole diagram must fit without sideways scrolling.
3. Compare the wide-screen look with the version before your change. Anything you did not mean to change should look identical.
4. After the change is merged, check that the "Publish diagram" run on the Actions tab is green, then open the published page and check it shows the change.
