// Rams Drive: the page side of the game. Takes taps, shows the panels, the results and the leaderboard.
// The rules and the play are in engine.js, the picture of the field in view.js, the pixel art in art.js and
// the sound in sound.js. Anyone can load these files. The names shown come from the roster on the server
// (/api/players) for signed-in team members and are made up for everyone else; none are in the code.
import * as E from "./engine.js";
import * as A from "./art.js";
import * as Snd from "./sound.js";
import { createView, COLOR } from "./view.js";

const LOGO_SRC = "/rams.webp";
const TEAM_SITE = '<a class="exit" href="/">&larr; Team site</a>';
const QUIT_HREF = "/play";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const $ = (id) => document.getElementById(id);
const api = async (path, opt = {}) => {
  const r = await fetch(path, { credentials: "same-origin", ...opt });
  if (!r.ok) throw new Error((await r.text().catch(() => "")) || "Error " + r.status);
  return r.json();
};
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch {} return null; };
const logoImg = LOGO_SRC ? `<img src="${LOGO_SRC}" alt="">` : "";

// Receivers left to right as they line up, each with her own colour on the field and on her button.
const ORDER = ["X", "Y", "C", "Z"];
const IDX = { C: 1, X: 2, Y: 3, Z: 4 };
const GOLD = "#f2c81e";

const S = { root: null, me: null, roster: [], board: null, g: null, qbId: "", tips: true, key: "", hike: 0, paused: false, looks: null, lookKey: -1, hint: "", look: null, seed: 1, last: {}, cuts: [], cut: null, movesNew: true, five: [], guide: null, practiced: false, at: "", subSel: null, slotSel: null, sheetRole: "", level: "normal", tgtOpen: false, boosts: 0 };
S.tips = store("rams-drive-tips") !== "off";
S.movesNew = store("rams-drive-moves") !== "used"; // nobody on this phone has tried a special move yet
if (E.LEVELS[store("rams-drive-level")]) S.level = store("rams-drive-level"); // Easy, Normal or Hard, as last chosen on this phone
try { S.look = JSON.parse(store("rams-drive-look") || "null"); } catch {}
if (!S.look || typeof S.look !== "object") S.look = { skin: Math.floor(Math.random() * A.SKINS.length), hair: Math.floor(Math.random() * 5), style: Math.floor(Math.random() * A.STYLES.length) };

export async function start(root, me) {
  S.root = root; S.me = me || {};
  freshen();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) freshen(); });
  S.visitor = !S.me.member;
  if (S.visitor) {
    S.roster = E.madeUpRoster(); S.board = null;
    S.qbId = S.roster[0].id;
    deal();
    return home();
  }
  root.innerHTML = '<div class="gate"><p>Loading the roster…</p></div>';
  try {
    const d = await api("/api/players");
    S.roster = d.roster.map((r) => ({ id: r.id, first: r.first, last: r.last, n: (d.players[r.id] || {}).n ?? null, you: !!r.you }));
  } catch { S.roster = []; }
  try { S.board = await api("/api/game"); } catch { S.board = null; }
  const you = S.roster.find((p) => p.you), saved = store("rams-drive-qb") || "";
  S.qbId = (you || S.roster.find((p) => p.id === saved) || S.roster[0] || {}).id || "";
  deal();
  home();
}
// ---- A new version of the game ----
// The game is one page that never reloads by itself, so a phone that has had it open since yesterday would
// go on playing yesterday's game. The server says which version of each file it has (its ETag). They are
// noted when the page loads and looked at again whenever the start screen comes up, or the page comes back
// from the background with the start screen showing: if a file has changed, the page loads itself again.
// Never in the middle of a game, and at most once a minute.
const FILES = ["/play", "/game/main.js", "/game/engine.js", "/game/view.js", "/game/art.js", "/game/sound.js"];
let version = "";
async function freshen() {
  let now = "";
  try {
    const tags = await Promise.all(FILES.map(async (f) => { const r = await fetch(f, { method: "HEAD", cache: "no-store" }); return (r.ok && r.headers.get("etag")) || ""; }));
    if (tags.every(Boolean)) now = tags.join();
  } catch {}
  if (!now) return;
  if (!version) { version = now; return; }
  let lately = false;
  try { lately = Date.now() - +(sessionStorage.getItem("rams-drive-reload") || 0) < 60000; } catch { lately = true; }
  if (now === version || S.at !== "home" || lately) return;
  try { sessionStorage.setItem("rams-drive-reload", String(Date.now())); } catch {}
  location.reload();
}

// What a visitor sees where the leaderboard would be.
const visitorNote = () => !S.me.loginReady ? '<p class="quiet">You are playing with made-up players. The team\'s own squad and leaderboard are for Rams families.</p>'
  : S.me.signedIn ? `<p class="quiet">You're signed in, but your email isn't on the team's invite list yet, so you are playing with made-up players. Ask Coach to add it to play with the squad and get on the leaderboard.</p>`
  : '<p class="quiet">You are playing with made-up players. Rams families: <a href="/#play-signin">sign in</a> to play with our own squad and get on the leaderboard.</p>';

// What everyone signed in and on the team's list sees there: the name the board shows for them, and where to change it.
const youNote = () => S.me.name ? `<p class="quiet">Your results go on the leaderboard as <b>${esc(S.me.name)}</b>. <a href="/#your-name">${S.me.first || S.me.last ? "Change your name" : "Add your name"}</a></p>` : "";

// ---- Leaderboard ----
const record = (r) => `${r.w}-${r.l}${r.t ? "-" + r.t : ""}`;
const boardHtml = (b) => {
  if (!b) return '<p class="quiet">The leaderboard could not be loaded.</p>';
  if (!b.board.length) return '<p class="quiet">Nobody has finished a game yet. Be the first.</p>';
  return `<table class="board"><thead><tr><th></th><th>Player</th><th>W-L</th><th>Points</th><th>Passes</th></tr></thead><tbody>${b.board.map((r, i) =>
    `<tr${r.you ? ' class="you"' : ""}><td>${i + 1}</td><td>${esc(r.name)}${r.you ? " <i>you</i>" : ""}</td><td>${record(r)}</td><td>${r.diff > 0 ? "+" : ""}${r.diff}</td><td>${r.pct}%</td></tr>`).join("")}</tbody></table>
    <p class="quiet">Most wins first. Level on wins: points scored minus points given up, then the share of passes completed.</p>`;
};

// ---- Start screen ----
const HOW = `<ol class="how">
  <li><b>Pick the routes.</b> Before the snap, tap a name under the field and choose where she runs. Her defender is <b>backed off? Throw short. Up close? Run past her.</b></li>
  <li><b>Team plan.</b> Safe, Balanced or Bold sets all four routes with one tap: short and sure, a mix, or deep for the big play. You can still change any one route afterwards. On defense the plan tells your teammates to back off or play up close.</li>
  <li><b>Pick a target.</b> Tap <b>&#9734; Target</b> in the top right corner of the field and choose a receiver, or tap the player herself on the field. She gets a gold star, and your quarterback throws to her as soon as she makes her cut. If a defender is all over her, the quarterback won't force it and looks for someone else. With no target she throws to whoever gets open.</li>
  <li><b>Snap, then tap the field.</b> Your players run, throw and defend by themselves. Your job: <b>tap anywhere on the field, again and again.</b> Every tap fills the <b>Boost bar</b> at the side of the field.</li>
  <li><b>Team boost.</b> Until the bar is full, everybody plays at her normal speed. When it is full, <b>everyone on your team gets the boost at once</b> for a few seconds: your receivers and your runner are faster, and on defense your whole team is faster, reaches further for the flag and knocks down more passes. Then the bar starts again, and it keeps what you put in from play to play.</li>
  <li><b>Special moves</b> are the glowing gold buttons at the bottom of the field. Tap one when it glows. Each works <b>once a game</b>.</li>
  <li><b>Subs.</b> Between plays, tap Subs to bring someone in off the bench or swap two players' spots.</li></ol>`;
const MORE = `<p class="quiet">After the snap you can also tap a name under the field to throw to her right away. On a computer, click the field or tap the Space bar to fill the Boost bar. The keys 1 to 4 throw to a receiver, and the arrow keys move your own player by hand if you want to.</p>`;

const RULES_HTML = `<ol class="how">
  <li>A game is <b>3 drives for each team</b>. Every drive starts on the offense's own 5-yard line.</li>
  <li><b>4 downs to cross midfield, then 3 plays to score.</b></li>
  <li>The rusher starts <b>7 yards back</b>, and the quarterback has <b>7 seconds</b> to throw. She may not run across the line with the ball.</li>
  <li>Nobody can throw the length of the field. A pass that is too far for her arm comes down short, incomplete.</li>
  <li>Touchdown 6 points. Extra point: 1 from the 5-yard line or 2 from the 10.</li></ol>`;

// ---- Abilities and your five ----
// Abilities are dealt by chance for every game and never kept, so nobody on the roster is rated.
function deal() {
  const d = E.dealAbilities(S.roster.length);
  S.roster.forEach((p, i) => { p.a = d[i]; });
}
const fullName = (p) => p.first + (p.last ? " " + p.last : "");
const abHtml = (a) => `<span class="abils">${E.ABILITY_IDS.map((k) => `<span class="ab-${k}" title="${E.ABILITIES[k].name}: ${a[k]} of 5"><small>${E.ABILITIES[k].short}</small><u>${[1, 2, 3, 4, 5].map((n) => `<i${n <= a[k] ? ' class="on"' : ""}></i>`).join("")}</u></span>`).join("")}</span>`;
// One player as a row: her spot, her name, what she is best at this game, and her four abilities.
const playerRow = (p, attr, spot, on, off = false) => `<button type="button" class="pl" ${attr} aria-pressed="${on}"${off ? " disabled" : ""}><i class="pos">${spot}</i><span class="who"><b>${esc(fullName(p))}</b><small>${E.abilityLabel(p.a)}</small></span>${abHtml(p.a)}</button>`;
// The five spots, in the engine's order: quarterback, center, then the receivers left, slot and right.
const POS = ["QB", "C", "WR", "WR", "WR"];
const POS_NAME = ["Quarterback", "Center", "Receiver, left", "Receiver, slot", "Receiver, right"];
const LINE = [2, 3, 1, 4]; // how they stand on the line, left to right
const teamSize = () => Math.min(5, S.roster.length);
// Keep the five valid. S.five has one entry per spot, a player's id or null for an empty spot. The quarterback
// is who you play as. fillUp: the empty spots are given out by chance.
function fixFive(fillUp) {
  const ids = new Set(S.roster.map((p) => p.id)), n = teamSize(), seen = new Set([S.qbId]);
  const five = Array.from({ length: n }, (_, i) => S.five[i] || null);
  if (five.indexOf(S.qbId) > 0) five[five.indexOf(S.qbId)] = five[0]; // she swaps spots with the old quarterback
  five[0] = S.qbId || null;
  for (let i = 1; i < n; i++) { if (!ids.has(five[i]) || seen.has(five[i])) five[i] = null; else seen.add(five[i]); }
  if (fillUp) {
    const rest = S.roster.filter((p) => !seen.has(p.id)).map((p) => [Math.random(), p]).sort((x, y) => x[0] - y[0]);
    for (let i = 0; i < n; i++) if (!five[i] && rest.length) five[i] = rest.pop()[1].id;
  }
  S.five = five;
}

// Easy, Normal or Hard. The picker is on the start screen and on the final score; the choice is kept on this phone.
const levelHtml = () => `<div class="levels" id="levels"><div role="group" aria-label="Level"><span>Level</span>${E.LEVEL_IDS.map((id) => `<button type="button" data-level="${id}" aria-pressed="${S.level === id}">${S.level === id ? "<i>&#10003;</i>" : ""}${E.LEVELS[id].name}</button>`).join("")}</div><p>${E.LEVELS[S.level].what}</p></div>`;
function wireLevels() {
  const el = $("levels"); if (!el) return;
  el.onclick = (e) => {
    const t = e.target.closest("[data-level]"); if (!t || !E.LEVELS[t.dataset.level]) return;
    S.level = t.dataset.level; store("rams-drive-level", S.level);
    Snd.unlock(); Snd.sfx("pick");
    el.outerHTML = levelHtml(); wireLevels();
    const again = S.root.querySelector(`[data-level="${S.level}"]`); if (again) again.focus();
  };
}

function home() {
  S.g = null; S.guide = null; S.slotSel = null; S.at = "home"; Snd.musicStop();
  freshen();
  if (!S.roster.every((p) => p.a)) deal();
  fixFive(true);
  const opts = S.roster.map((p) => `<option value="${esc(p.id)}"${p.id === S.qbId ? " selected" : ""}>${esc(fullName(p))}</option>`).join("");
  const pick = (id, label, names, val) => `<label>${label}<select id="${id}">${names.map((n, i) => `<option value="${i}"${i === val ? " selected" : ""}>${n}</option>`).join("")}</select></label>`;
  const done = S.practiced; S.practiced = false;
  S.root.innerHTML = `<div class="home">
    <header class="top">${TEAM_SITE}</header>
    <div class="title">${logoImg}<div><h1>Rams Drive</h1><p>Flag football the way our league plays it. Call the routes, read the defense, pull the flag.</p></div></div>
    ${done ? '<p class="ready-note"><b>Practice done.</b> You know the moves. Time for a real game!</p>' : ""}
    <section class="card">
      <button type="button" class="btn solid big" id="go">Play a game</button>
      <button type="button" class="btn big" id="showme">Show me how</button>
      ${levelHtml()}
      <p class="quiet">Show me how is a short practice where Coach walks you through every tap. Or choose your players below first.</p>
      ${opts ? `<label for="qb">Who are you playing as?</label><select id="qb">${opts}</select>` : ""}
      <div class="lookrow"><canvas id="look" width="240" height="162" aria-label="Your player"></canvas>
        <div class="lookpick">${pick("l-style", "Hair", A.STYLE_NAMES, S.look.style)}${pick("l-hair", "Hair colour", A.HAIR_NAMES, S.look.hair)}${pick("l-skin", "Skin tone", A.SKINS.map((_, i) => "Tone " + (i + 1)), S.look.skin)}</div></div>
      ${S.roster.length ? `<div class="teamhead"><h2>Your five</h2>${S.roster.length > 5 ? '<button type="button" class="ghost" id="shuffle">Pick for me</button>' : ""}</div>
      <div class="lineup" id="lineup"></div>
      <p class="team-note" id="team-note" role="status"></p>
      <div class="team" id="team"></div>
      <p class="quiet">The quarterback is who you play as. Abilities are dealt fresh for every game, and everyone gets the same total, so everybody has her turn to be the fast one. You can make substitutions during the game.</p>` : ""}
      <p class="quiet">The game has music and sound. You can switch it off in the Menu.</p>
      ${S.visitor ? visitorNote() : youNote()}
    </section>
    <section class="card"><h2>How to play</h2>${HOW}${MORE}</section>
    <section class="card"><h2>The rules</h2>${RULES_HTML}
      <div class="moves">${E.SPECIAL_IDS.map((id) => `<p><b>${E.SPECIALS[id].name}</b> <i>${E.SPECIALS[id].side === "o" ? "offense" : "defense"}</i><br>${E.SPECIALS[id].what}</p>`).join("")}</div>
      <h3 class="sub">Abilities</h3>
      <div class="moves">${E.ABILITY_IDS.map((k) => `<p><b><i class="ab-dot ab-${k}"></i>${E.ABILITIES[k].name}</b> <i>${E.ABILITIES[k].short}</i><br>${E.ABILITIES[k].what}</p>`).join("")}</div></section>
    ${S.visitor ? "" : `<section class="card"><h2>Leaderboard</h2>${boardHtml(S.board)}</section>`}
  </div>`;
  const qb = $("qb");
  const drawLook = () => {
    const x = $("look").getContext("2d"), me = S.roster.find((p) => p.id === S.qbId), look = { team: "rams", ...S.look, n: me ? me.n : null };
    x.imageSmoothingEnabled = false; x.fillStyle = "#378c48"; x.fillRect(0, 0, 240, 162); x.fillStyle = "#3f9a4f"; x.fillRect(0, 0, 240, 81);
    [["front", "idle"], ["back", "qb"], ["side", "run"]].forEach(([v, p], i) => x.drawImage(A.player(look, v, p, 0), i * 80 - 20, 0, 120, 162));
  };
  // Your five. The five spots are drawn the way the team lines up; the players under them stay in roster
  // order and only light up. Tap a spot and then a player to put her there (or another spot to swap the two).
  // Tapping a player with no spot chosen puts her in the first empty spot, or takes her off.
  const byId = (id) => S.roster.find((p) => p.id === id);
  const drawTeam = (msg = "") => {
    if (!$("team")) return;
    const n = teamSize(), sel = S.slotSel, empty = S.five.filter((id) => !id).length;
    const slot = (i) => {
      const p = i < n ? byId(S.five[i]) : null;
      return `<button type="button" class="slot${i === 0 ? " qb" : ""}" data-slot="${i}" aria-pressed="${sel === i}"${i < n ? "" : " disabled"} aria-label="${POS_NAME[i]}: ${p ? esc(p.first) : i < n ? "empty" : "a spare Ram"}"><i>${POS[i]}</i><b>${p ? esc(p.first) : i < n ? "Empty" : "Spare"}</b></button>`;
    };
    $("lineup").innerHTML = `<div class="line">${LINE.map(slot).join("")}</div><div class="back">${slot(0)}</div>`;
    $("team").innerHTML = S.roster.map((p) => { const at = S.five.indexOf(p.id); return playerRow(p, `data-pl="${esc(p.id)}"`, at >= 0 ? POS[at] : "+", at >= 0); }).join("");
    $("team-note").innerHTML = msg || (sel != null ? `Now tap who plays <b>${POS_NAME[sel]}</b>. Or tap another spot to swap the two.`
      : empty ? `${empty} empty spot${empty > 1 ? "s" : ""}. Tap a player to add her, or just play and ${empty > 1 ? "they are" : "it is"} filled for you.`
      : "Tap a spot, then a player, to choose who plays where.");
  };
  const setQb = () => { S.qbId = S.five[0]; store("rams-drive-qb", S.qbId); if (qb) qb.value = S.qbId; drawLook(); };
  if ($("lineup")) $("lineup").onclick = (e) => {
    const t = e.target.closest("[data-slot]"); if (!t) return;
    const i = +t.dataset.slot, sel = S.slotSel;
    Snd.unlock();
    if (sel == null) S.slotSel = i;
    else if (sel === i) S.slotSel = null;
    else if ((i === 0 && !S.five[sel]) || (sel === 0 && !S.five[i])) { S.slotSel = i; return drawTeam("The quarterback's spot can't be left empty. Tap a player for it."); }
    else { [S.five[sel], S.five[i]] = [S.five[i], S.five[sel]]; S.slotSel = null; setQb(); }
    Snd.sfx("pick"); drawTeam();
  };
  if ($("team")) $("team").onclick = (e) => {
    const t = e.target.closest("[data-pl]"); if (!t) return;
    const id = t.dataset.pl, at = S.five.indexOf(id), sel = S.slotSel;
    Snd.unlock();
    if (sel != null) {
      // Into the chosen spot. If she already had a spot, whoever was here takes it.
      const was = S.five[sel];
      if (at === 0 && !was) return drawTeam("She is your quarterback, and that spot can't be left empty. Tap the <b>QB</b> spot, then another player, first.");
      if (at >= 0 && at !== sel) S.five[at] = was;
      S.five[sel] = id; S.slotSel = null;
    } else if (at === 0) return drawTeam("She is your quarterback. To change that, tap the <b>QB</b> spot, then another player.");
    else if (at > 0) S.five[at] = null;
    else {
      const free = S.five.findIndex((x) => !x);
      if (free < 0) return drawTeam("Your five is full. Tap a spot above, then tap her to put her in it.");
      S.five[free] = id;
    }
    setQb(); Snd.sfx("pick"); drawTeam();
  };
  if ($("shuffle")) $("shuffle").onclick = () => { S.five = [S.qbId]; S.slotSel = null; fixFive(true); Snd.unlock(); Snd.sfx("pick"); drawTeam(); };
  if (qb) qb.onchange = () => { S.qbId = qb.value; store("rams-drive-qb", S.qbId); S.slotSel = null; fixFive(false); drawLook(); drawTeam(); };
  for (const k of ["style", "hair", "skin"]) $("l-" + k).onchange = (e) => { S.look[k] = +e.target.value; store("rams-drive-look", JSON.stringify(S.look)); drawLook(); };
  drawLook(); drawTeam(); wireLevels();
  $("go").onclick = () => {
    if (store("rams-drive-help") === "seen") return play();
    // First game on this phone: offer the practice first.
    store("rams-drive-help", "seen"); Snd.unlock();
    const el = document.createElement("div");
    el.className = "ask"; el.id = "ask";
    el.innerHTML = `<div class="ask-in" role="dialog" aria-modal="true" aria-labelledby="ask-h"><h3 id="ask-h">First time playing?</h3>
      <p>Coach can walk you through a few practice plays first. It takes about three minutes, and you learn by doing.</p>
      <button type="button" class="btn solid big" data-ask="show">Show me how</button><button type="button" class="btn big" data-ask="play">Just play</button></div>`;
    el.onclick = (e) => { const t = e.target.closest("[data-ask]"); if (!t) return; el.remove(); if (t.dataset.ask === "show") guideStart(); else play(); };
    document.body.appendChild(el);
    el.querySelector("button").focus();
  };
  $("showme").onclick = () => { store("rams-drive-help", "seen"); guideStart(); };
  if (done) window.scrollTo(0, 0);
}

// ---- Game screen ----
let cv, view, last = 0, raf = 0, fresh = true;

function play() {
  S.at = "game";
  Snd.unlock(); Snd.musicStart(); Snd.musicMood(false);
  S.seed = (Date.now() ^ (Math.random() * 2 ** 31)) >>> 0;
  fixFive(true);
  // In the practice everybody is average and the level is Normal, so that each play goes the way Coach says it will.
  S.g = E.createGame({ seed: S.seed, roster: S.guide ? S.roster.map(({ a, ...p }) => p) : S.roster, qbId: S.qbId, five: S.five, level: S.guide ? "normal" : S.level });
  S.root.innerHTML = `<div class="game">
    <header class="hud"><button type="button" class="menu" id="menu" aria-haspopup="dialog">&#9776; Menu</button>
      <div class="score"><b>RAMS</b><span id="s-us">0</span><i>:</i><span id="s-them">0</span><b>VISITORS</b></div></header>
    <div class="downbar"><span class="side" id="side"></span><span id="down"></span><span class="drive" id="drive"></span></div>
    <div class="fieldwrap" id="wrap"><canvas id="field" aria-label="The field"></canvas>
      <div class="clock" id="clock" hidden><i id="clock-bar"></i><span>7 seconds to throw</span></div>
      <div class="boostbar" id="boostbar" aria-hidden="true"><span>BOOST</span><i id="boost-fill"></i></div>
      <div class="tgtbox" id="tgt" hidden></div>
      <div class="specials" id="specials"></div></div>
    <div class="panelwrap"><div class="panel" id="panel"></div></div>
    <div class="sheet" id="sheet" hidden></div>
    <div class="coach" id="coach" role="status" hidden><b>Coach</b><p></p><small></small></div>
    <i class="g-arrow" id="g-arrow" hidden></i><i class="g-spot" id="g-spot" hidden><b>Tap here!</b></i>
  </div>`;
  cv = $("field");
  const logo = LOGO_SRC ? Object.assign(new Image(), { src: LOGO_SRC }) : null;
  view = createView(cv, { logo });
  $("menu").onclick = () => openMenu();
  // The whole playing area takes taps, every finger on its own: before the snap a tap on a receiver picks
  // your target, and while the ball is live every tap fills the boost bar.
  $("wrap").addEventListener("pointerdown", onDown);
  $("wrap").addEventListener("contextmenu", (e) => e.preventDefault());
  $("tgt").addEventListener("click", onTarget);
  $("panel").addEventListener("click", onPanel);
  $("sheet").addEventListener("click", onSheet);
  $("specials").addEventListener("click", (e) => {
    const t = e.target.closest("button"); if (!t || !S.g || S.paused) return;
    Snd.unlock();
    if (!E.canUse(S.g, t.dataset.sp) || !may("sp:" + t.dataset.sp)) return;
    if (!E.useSpecial(S.g, t.dataset.sp)) return;
    if (t.dataset.sp === "fire") Snd.sfx(S.g.play.armed.fire ? "fireOn" : "tap");
    if (S.movesNew) { S.movesNew = false; store("rams-drive-moves", "used"); }
    S.key = "";
  });
  addEventListener("resize", resize);
  if (window.ResizeObserver) new ResizeObserver(resize).observe($("wrap"));
  addEventListener("keydown", onKey); addEventListener("keyup", onKey);
  resize();
  S.key = ""; S.hike = 0; S.lookKey = -1; S.looks = null; S.paused = false; S.last = {}; S.cuts = []; S.cut = null; S.was = null; S.bar = ""; S.tgtOpen = false; S.boosts = 0; fresh = true;
  last = performance.now();
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(frame);
}

function resize() {
  if (!cv || !cv.isConnected) return;
  const wrap = $("wrap");
  view.resize(Math.max(200, Math.min(wrap.clientWidth, 560)), Math.max(160, wrap.clientHeight));
}

// Who looks like what this game. You look the way you chose; everyone else is shuffled, a new way each game.
function makeLooks() {
  const g = S.g, R = E.rng(S.seed ^ 0x5bd1e995), rnd = (n) => Math.floor(R() * n);
  const some = (team, n) => ({ team, skin: rnd(A.SKINS.length), hair: rnd(5), style: rnd(A.STYLES.length), n });
  if (!S.looks) {
    S.looks = { byId: new Map(), spare: [], them: [], ref: { team: "ref", skin: rnd(5), hair: rnd(6), style: 3, n: null } };
    for (const p of g.roster) S.looks.byId.set(p.id, p.id === (g.roster.find((q) => q.id === g.qbId) || g.roster[0]).id ? { team: "rams", ...S.look, n: p.n } : some("rams", p.n));
    for (let i = 0; i < 5; i++) S.looks.spare.push(some("rams", 20 + i * 7));
    const nums = [2, 5, 8, 11, 14, 22, 30, 44].sort(() => R() - 0.5);
    for (let i = 0; i < 8; i++) S.looks.them.push(some("vis", nums[i]));
  }
  S.looks.us = g.lineup.map((p, i) => S.looks.byId.get(p.id) || (i === 0 ? { team: "rams", ...S.look, n: null } : S.looks.spare[i]));
  const on = new Set(g.lineup.map((p) => p.id));
  S.looks.subs = g.roster.filter((p) => !on.has(p.id)).slice(0, 5).map((p) => S.looks.byId.get(p.id));
}

// ---- Input ----
// A tap on the playing area. Your players move by themselves, so nothing here steers anybody.
function onDown(e) {
  const g = S.g; if (!g || S.paused || e.target.closest("button")) return;
  e.preventDefault(); Snd.unlock();
  if (g.mode === "live") return void boost(e); // also while a special move's panel is up: no tap is lost
  if (view.cutting) return;
  // The list of targets is open: a tap beside it shuts it again and does nothing else.
  if (S.tgtOpen) { if (!e.target.closest(".tgt-list") && !S.guide) { S.tgtOpen = false; S.key = ""; } return; }
  // Before the snap: tap one of your receivers and she is your target. Tap her again to take the star off.
  if (g.mode !== "call" || g.poss !== "us" || e.target !== cv) return;
  // The tap has to be on her or on her name, and nearer to her than to your quarterback.
  const who = view.nearestOnScreen(e.clientX, e.clientY, g.play.off, Math.min(64, cv.clientWidth * 0.17));
  if (who && who.role !== "QB" && may("star:" + who.role)) star(who.role);
}
// Give a receiver the star, or take it off her again (a tap on the player herself on the field).
function star(role) { target(S.g.target !== role ? role : null); }
// Your target is this receiver, or nobody (your quarterback throws to whoever gets open).
function target(role) {
  const g = S.g;
  if (!E.setTarget(g, role)) return;
  Snd.sfx("pick"); S.key = ""; S.tgtOpen = false;
  if (role) { view.burst("catch", g.play.off[IDX[role]]); view.callOut("THROW TO " + g.lineup[IDX[role]].first.slice(0, 10).toUpperCase(), GOLD, 1.3); }
  else view.callOut("NO TARGET: WHOEVER IS OPEN", "#ffffff", 1.3);
}
// The Target button in the corner of the field and its list: open or shut the list, or pick from it.
function onTarget(e) {
  const g = S.g, t = e.target.closest("button"); if (!t || !g || S.paused || view.cutting || g.mode !== "call" || g.poss !== "us") return;
  Snd.unlock();
  if (t.id === "tgt-btn") { if (!may("tgt")) return; Snd.sfx("tap"); S.tgtOpen = !S.tgtOpen; S.key = ""; }
  else if (t.dataset.tgt !== undefined && may(t.dataset.tgt ? "star:" + t.dataset.tgt : "star:")) target(t.dataset.tgt || null);
}
// A tap anywhere on the playing area while the ball is live (or the Space bar) fills the team's boost bar.
// A ring pops where the finger landed, the bar jumps and the note climbs with it. Nobody is any faster
// until the bar is full: then the whole team gets the boost at once (see react()).
function boost(e) {
  const g = S.g; if (!g || S.paused) return;
  if (!E.hustle(g)) return;
  if (S.guide) S.guide.taps++;
  const wrap = $("wrap"), bar = $("boostbar"), box = wrap.getBoundingClientRect();
  bar.classList.remove("hit"); void bar.offsetWidth; bar.classList.add("hit");
  Snd.sfx("hustle", g.boost.left > 0 ? 1 : g.boost.bar);
  // Where the tap landed. The Space bar has no place of its own, so its ring pops on your player.
  const who = g.poss === "us" ? g.play.carrier || g.play.off[0] : g.play.def.find((d) => d.human);
  const at = e ? { x: e.clientX, y: e.clientY } : who ? view.screen(who) : null;
  if (!at || wrap.querySelectorAll(".tapfx").length > 14) return;
  const fx = document.createElement("i");
  fx.className = "tapfx";
  fx.style.left = at.x - box.left + "px"; fx.style.top = at.y - box.top + "px";
  fx.addEventListener("animationend", () => fx.remove());
  wrap.appendChild(fx);
}
const held = {};
function onKey(e) {
  const g = S.g; if (!g || !cv || !cv.isConnected || S.paused) return;
  // Space bar: a tap on the field, on a computer. Holding it down does not count; tap it.
  if (e.key === " " && e.target === document.body) { e.preventDefault(); if (e.type === "keydown" && !e.repeat && g.mode === "live") boost(null); }
  if (S.guide) return;
  if (e.type === "keydown") { const n = "1234".indexOf(e.key); if (n >= 0 && g.poss === "us" && g.mode === "live" && !view.cutting) E.throwTo(g, IDX[ORDER[n]]); }
  if (e.key.startsWith("Arrow")) { held[e.key] = e.type === "keydown"; e.preventDefault(); }
}
// An extra on a computer: the arrow keys move your own player by hand (the quarterback, the girl with the
// ball, or your defender). Let go and she is on her own again.
function keysToInput(g) {
  const dx = (held.ArrowRight ? 1 : 0) - (held.ArrowLeft ? 1 : 0), dy = (held.ArrowUp ? 1 : 0) - (held.ArrowDown ? 1 : 0);
  g.input.qb = g.input.steer = g.input.move = null;
  if (g.mode !== "live" || !(dx || dy)) return;
  const P = g.play, us = g.poss === "us", who = us ? (P.phase === "run" ? P.carrier : P.off[0]) : P.def.find((d) => d.human);
  const to = { x: who.x + dx * 4 * (us ? 1 : -1), y: who.y + dy * 4 * (us ? 1 : -1) };
  if (us && P.phase === "pocket") g.input.qb = to; else if (us && P.phase === "run") g.input.steer = to; else if (!us) g.input.move = to;
}
function onPanel(e) {
  const g = S.g, t = e.target.closest("button"); if (!t || !g) return;
  Snd.unlock();
  if (t.dataset.role) { if (may("role:" + t.dataset.role)) { Snd.sfx("tap"); openSheet(t.dataset.role); } }
  else if (t.dataset.throw) { if (!view.cutting && may("throw:" + t.dataset.throw)) E.throwTo(g, +t.dataset.throw); }
  else if (t.id === "subs") { Snd.sfx("tap"); openSubs(); }
  else if (t.dataset.style) {
    const id = t.dataset.style;
    if (may("style:" + id) && E.setStyle(g, id)) { Snd.sfx("pick"); view.callOut(PLAN_SAYS[g.poss === "us" ? "o" : "d"][id], GOLD, 1.5); S.key = ""; }
  }
  else if (S.guide && t.id === "next") { if (may("next")) { Snd.sfx("tap"); guideNext(); } }
  else if (S.guide && !may(t.id === "snap" ? "snap" : "other")) return;
  else if (t.dataset.job) { Snd.sfx("pick"); E.setRole(g, t.dataset.job); S.key = ""; }
  else if (t.dataset.xp) { Snd.sfx("pick"); E.chooseXp(g, +t.dataset.xp); fresh = true; }
  else if (t.id === "snap") {
    if (g.poss === "us") E.snap(g);
    else if (!S.hike) { S.hike = performance.now() + 900; t.disabled = true; t.textContent = "Set…"; }
  } else if (t.id === "next") { Snd.sfx("tap"); E.next(g); view.clear(); fresh = true; if (g.mode === "over") finish(); }
}
// What the field says when you pick a team plan.
const PLAN_SAYS = { o: { safe: "SAFE: SHORT PASSES", balanced: "BALANCED: A MIX", bold: "BOLD: GO DEEP!" }, d: { safe: "SAFE: STAY BACK", balanced: "BALANCED: MIX IT UP", bold: "BOLD: UP CLOSE!" } };

// ---- Menu: sound, tips, how to play, quit. The game waits while it is open. ----
const resume = () => { S.paused = false; last = performance.now(); };
function openMenu() {
  S.paused = true;
  const sw = (id, name, on, what) => `<button type="button" class="switch" id="${id}" role="switch" aria-checked="${on}"><span><b>${name}</b><small>${what}</small></span><i>${on ? "On" : "Off"}</i></button>`;
  $("sheet").innerHTML = `<div class="sheet-in menu-in" role="dialog" aria-label="Menu">
    <div class="sheet-top"><h3>Menu</h3><button type="button" class="ghost" data-close>Close</button></div>
    <div class="switches">${sw("m-sound", "Sound", Snd.soundOn(), "Music and sound effects")}${sw("m-tips", "Tips", S.tips, "Coach's reads and hints")}</div>
    ${S.guide ? "" : `<p class="quiet">Level: <b>${E.LEVELS[S.g.level].name}</b>. You can change it on the start screen, before a game.</p>`}
    <h3 class="sub">How to play</h3>
    ${HOW}
    <button type="button" class="btn solid big" data-close>Back to the ${S.guide ? "practice" : "game"}</button>
    ${S.guide ? "" : '<button type="button" class="btn" id="m-show">Show me how (leaves this game)</button>'}
    <a class="btn" href="${QUIT_HREF}" id="quit">Quit this ${S.guide ? "practice" : "game"}</a></div>`;
  $("sheet").hidden = false;
  const flipSw = (id, now) => { const b = $(id); b.setAttribute("aria-checked", now); b.querySelector("i").textContent = now ? "On" : "Off"; };
  $("m-sound").onclick = () => { Snd.setSound(!Snd.soundOn()); flipSw("m-sound", Snd.soundOn()); Snd.sfx("pick"); };
  $("m-tips").onclick = () => { S.tips = !S.tips; store("rams-drive-tips", S.tips ? "on" : "off"); flipSw("m-tips", S.tips); S.key = ""; };
  if ($("m-show")) $("m-show").onclick = (e) => { e.stopPropagation(); cancelAnimationFrame(raf); guideStart(); };
}

// ---- "Show me how": a practice where Coach tells you each tap, and the game waits for you ----
// A real game, played for you to learn on: the Visitors' defense is set by hand, they have no special
// moves, everybody is average, and nothing is saved. Each step says what Coach says, what to point at,
// which taps count (everything else is ignored; a tap on the field while the ball is live always counts,
// it is a boost), and when the step is done. A step with `hold` stops the play until you have done it.
// A step with `taps` asks for that many taps on the field and shows a ring to tap in (`ring`: the ring
// alone). `enter` sets something up when the step starts. `low` moves Coach's words down the field, for a
// step that points at the Target button at the top of it.
const pn = (g, role) => `<b>${esc(g.lineup[IDX[role]].first)}</b>`;
const caught = (g) => g.result && (g.result.kind === "down" || g.result.kind === "td");
// A practice play that went wrong is run again, but not for ever: after three goes Coach moves on.
const redo = (g) => !caught(g) && S.guide.tries < 3;
const GUIDE = [
  // Play 1: pick a route and a target, snap, and tap the field.
  { seg: 0, say: (g) => `You are the quarterback, in the gold ring. The four buttons below are your receivers. Tap ${pn(g, "X")} to pick her route.`, point: '[data-role="X"]', allow: ["role:X"], done: () => S.sheetRole === "X" && !$("sheet").hidden },
  { say: () => "Look at her defender: she is <b>up close, on her outside</b>. So cut inside, away from her. Tap <b>In</b>.", point: '[data-route="in"]', allow: ["route:in"], done: (g) => g.routes.X === "in" && $("sheet").hidden },
  { low: true, say: () => "Good. Now tell your quarterback who gets the ball. Tap <b>&#9734; Target</b>, in the top right corner of the field.", point: "#tgt-btn", allow: ["tgt"], done: () => S.tgtOpen },
  { low: true, say: (g) => `There are your four receivers, in the order they line up. Tap ${pn(g, "X")}.`, point: '[data-tgt="X"]', allow: ["star:X"], done: (g) => g.target === "X" },
  { say: (g) => `See the gold star? ${pn(g, "X")} is your target. Now tap <b>Snap the ball</b>.`, point: "#snap", allow: ["snap"], done: (g) => g.mode === "live" },
  { say: (g) => `Your players move by themselves. Your quarterback waits for ${pn(g, "X")} to make her cut…`, done: (g) => g.play.phase !== "pocket" },
  { say: () => "…and throws!", done: (g) => g.play.phase === "run" },
  { hold: true, taps: 5, say: () => "Caught! She runs by herself. Your job: <b>tap the field, fast, again and again</b>. Every tap fills the <b>Boost bar</b> on the left.", done: () => false },
  { say: () => "Keep tapping! When the bar is full, <b>everyone on your team</b> gets the boost at once.", done: () => false },
  { result: true, again: redo, button: (g) => (redo(g) ? "Try again" : "Next"),
    say: (g) => (caught(g) ? (g.result.kind === "td" ? "<b>Touchdown!</b> She ran away from everybody. That is a whole play!" : `A defender pulled her flag, so the play stops there: <b>${g.result.yards} yards</b>. That is a whole play!`) : redo(g) ? "That one got away. It happens to every quarterback. Let's try it again." : "That one got away too. It happens. Let's go on to the next thing."), point: "#next", allow: ["next"] },
  // Play 2: the team plan, and tapping from the snap.
  { seg: 1, say: () => "You can also set the whole team with one tap. That is the <b>team plan</b>. Tap <b>Bold</b>: everybody runs deep.", point: '[data-style="bold"]', allow: ["style:bold"], done: (g) => g.style.o === "bold" },
  { say: () => "See the routes change? Nobody has the star this time, so your quarterback throws to whoever gets open. Tap <b>Snap the ball</b>.", point: "#snap", allow: ["snap"], done: (g) => g.mode === "live" },
  { hold: true, taps: 3, say: () => "<b>Tap the field</b> right from the snap. The bar keeps what you put in from play to play.", done: () => false },
  { say: () => "Keep tapping while they run…", done: (g) => g.play.phase === "run" },
  { say: () => "Caught! Tap, tap, tap!", done: () => false },
  { result: true, again: redo, button: (g) => (redo(g) ? "Try again" : "Next"),
    say: (g) => (caught(g) ? "The plan picks the routes, your quarterback finds the open receiver, and your taps fill the bar for the team boost." : redo(g) ? "Not that time. Let's try it again." : "Not that time either. Let's go on to the next thing."), point: "#next", allow: ["next"] },
  // Play 3: special moves on offense.
  { seg: 2, say: (g) => `Now the fun part: <b>special moves</b>. They are superpowers, and each works once a game. ${pn(g, "Z")} has the star and runs deep. Tap <b>Fire Pass</b> to light it.`, point: '[data-sp="fire"]', allow: ["sp:fire"], done: (g) => g.play.armed.fire },
  { say: () => "It's lit. Nobody can intercept a Fire Pass or knock it down. Tap <b>Snap the ball</b>.", point: "#snap", allow: ["snap"], done: (g) => g.mode === "live" },
  { say: () => "Tap the field while she runs straight up the field…", done: (g) => g.play.phase !== "pocket" },
  { say: () => "Fire Pass!", done: (g) => g.play.phase === "run" && !view.cutting && !S.cuts.length && !S.cut },
  { hold: true, say: () => "She's got it, and the blast knocked her defender down. Now tap <b>Turbo</b>: 3 seconds of super speed, and nobody can pull her flag.", point: '[data-sp="turbo"]', allow: ["sp:turbo"], done: (g) => g.specials.us.turbo < 1 },
  { say: () => "<b>Tap the field</b> and send her to the end zone! Tap, tap, tap!", done: () => false },
  { result: true, again: redo, button: (g) => (redo(g) ? "Try again" : "Play defense"),
    say: (g) => (redo(g) ? "Let's run that one again." : !caught(g) ? "Now let's learn defense." : g.result.kind === "td" ? "<b>Touchdown!</b> That is 6 points. Now let's learn defense." : `<b>${g.result.yards} yards!</b> Now let's learn defense.`), point: "#next", allow: ["next"] },
  // Play 4: defense. Your defender plays by herself, and your taps fill the bar for a team boost.
  { seg: 3, say: () => "The Visitors have the ball now, and you see the field from the other side. You are the <b>Safety</b>, in the gold ring. Tap <b>Ready</b>.", point: "#snap", allow: ["snap"], done: (g) => g.mode === "live" },
  { hold: true, taps: 4, say: () => "Your defender plays by herself too: she stays deep and runs to the ball. Your job is the same: <b>tap the field</b> to fill the Boost bar.", done: () => false },
  { say: () => "That's it. Keep going! When the bar is full, your whole defense gets the boost.", done: (g) => g.play.phase === "run" },
  { hold: true, say: () => "She caught it! <b>Tap fast</b>, until the bar on the left is full.", ring: true, enter: (g) => { if (g.boost.left <= 0) g.boost.bar = Math.max(g.boost.bar, 0.8); }, done: (g) => g.boost.left > 0 && !view.cutting },
  { hold: true, say: () => "<b>Team boost!</b> Everyone on your team is faster and reaches further for the flag, for a few seconds. Now tap <b>Flag Dash</b> to rocket after her.", point: '[data-sp="dash"]', allow: ["sp:dash"], done: (g) => g.specials.us.dash < 1 },
  { say: () => "Keep tapping! Get her!", done: () => false },
  { result: true, again: (g) => !g.play.carrier && S.guide.tries < 2, button: (g) => (!g.play.carrier && S.guide.tries < 2 ? "One more" : "Finish practice"),
    say: (g) => (!g.play.carrier && S.guide.tries < 2 ? "Your team stopped that one before she could catch it. Let's see one more, so you can try the team boost and Flag Dash."
      : `${g.result.byYou ? "<b>You stopped her!</b> " : ""}That is the whole game: pick a plan, routes and a target, snap, and tap the field to fill the Boost bar. Use a special move when its button glows.`), point: "#next", allow: ["next"] },
];
const SEG_NAMES = ["Offense", "Team plan", "Special moves", "Defense"];
const gstep = () => (S.guide ? GUIDE[S.guide.i] : null);
// Is this tap the one Coach asked for? Outside the practice, every tap counts.
function may(action) {
  const st = gstep(); if (!st) return true;
  if ((st.allow || []).includes(action)) return true;
  const el = $("coach"); if (el) { el.classList.remove("no"); void el.offsetWidth; el.classList.add("no"); }
  return false;
}
function guideStart() {
  S.guide = { i: 0, seg: 0, taps: 0, tries: 0, el: null, acc: 0 };
  play();
  S.g.specials.them = Object.fromEntries(E.SPECIAL_IDS.map((id) => [id, 0]));
  guideSeg(0);
}
// Line up one of the four practice plays.
function guideSeg(n) {
  const g = S.g, G = S.guide, press = { press: true, shade: 0 };
  G.tries = n === G.seg ? G.tries + 1 : 1; G.seg = n;
  E.practiceDrive(g, n === 3 ? "them" : "us");
  E.setStyle(g, "balanced"); E.setTarget(g, null);
  g.boost.bar = n === 3 ? 0.4 : 0; g.boost.left = 0; S.tgtOpen = false; // on defense it is part full, so that you get to see a team boost
  if (n === 0) { E.setDefense(g, { deep: false, rush: true, rushX: 18, looks: [{ press: true, shade: 1 }, press, press] }); E.setRoute(g, "X", "slant"); }
  if (n === 1) E.setDefense(g, { deep: false, rush: true, rushX: 18, looks: [press, press, press] });
  if (n === 2) { E.setDefense(g, { deep: false, rush: true, rushX: 18, looks: [press, press, press] }); E.setRoute(g, "Z", "go"); E.setTarget(g, "Z"); g.specials.us.fire = g.specials.us.turbo = 1; }
  if (n === 3) { E.setRole(g, "safety"); g.specials.us.dash = 1; }
  view.clear(); fresh = true; S.cuts.length = 0; S.cut = null; S.hike = 0; S.sheetRole = ""; $("sheet").hidden = true;
  guideGo(GUIDE.findIndex((s) => s.seg === n));
}
function guideGo(i) {
  const G = S.guide; G.i = i; G.taps = 0; S.key = "";
  const st = GUIDE[i], el = $("coach");
  if (st.enter) st.enter(S.g);
  el.hidden = false; el.classList.remove("no"); el.classList.toggle("low", !!st.low);
  el.querySelector("p").innerHTML = st.say(S.g);
  el.querySelector("small").innerHTML = SEG_NAMES.map((n, k) => `<i${k === G.seg ? ' class="on"' : ""}>${n}</i>`).join("");
}
// Move on when a step is done. A play that ends early skips to its result card.
function guideCheck(g) {
  for (let n = 0; n < GUIDE.length; n++) {
    const st = gstep();
    if (st.result) return;
    if (g.mode === "dead" || (st.taps && S.guide.taps >= st.taps) || (st.done && st.done(g))) guideGo(S.guide.i + 1); else return;
  }
}
// The result card's button in the practice: run the play again, the next play, or the end.
function guideNext() {
  const st = gstep(), g = S.g;
  if (st.again && st.again(g)) return guideSeg(S.guide.seg);
  if (S.guide.seg < 3) return guideSeg(S.guide.seg + 1);
  cancelAnimationFrame(raf); S.practiced = true;
  home();
}
// Show what to tap: a bouncing arrow over a button, or a ring on the field to tap in.
function guidePoint(g) {
  const G = S.guide, st = gstep(), box = S.root.firstElementChild.getBoundingClientRect(), arrow = $("g-arrow"), ring = $("g-spot");
  $("coach").hidden = S.paused;
  const el = st.point && !S.paused && !view.cutting ? S.root.querySelector(st.point) : null;
  if (el !== G.el) { if (G.el) G.el.classList.remove("g-on"); if (el) el.classList.add("g-on"); G.el = el; }
  arrow.hidden = !el;
  if (el) { const r = el.getBoundingClientRect(); arrow.style.left = r.left + r.width / 2 - box.left + "px"; arrow.style.top = r.top - box.top + "px"; }
  const on = (st.taps || st.ring) && !S.paused && !view.cutting && g.mode === "live";
  ring.hidden = !on;
  if (on) {
    // In the middle of the part of the field you can see: under Coach's words, above the move buttons.
    // Any spot on the field counts; the ring only shows that the field is the thing to tap.
    const f = cv.getBoundingClientRect(), co = $("coach").getBoundingClientRect(), sp = $("specials").getBoundingClientRect();
    const top = Math.max(f.top, co.bottom), low = sp.height ? Math.min(f.bottom, sp.top) : f.bottom;
    ring.style.left = f.left + f.width / 2 - box.left + "px";
    ring.style.top = Math.max(top + 50, (top + low) / 2) - box.top + "px";
  }
}

// ---- Substitutions: between plays, bring someone in off the bench or swap two spots ----
const SPOTS = { us: ["QB", "C", "WR left", "WR slot", "WR right"], them: ["You", "Middle", "Covers left", "Covers slot", "Covers right"] };
function openSubs() {
  const g = S.g; if (!g || g.mode !== "call") return;
  S.paused = true; S.subSel = null;
  drawSubs();
  $("sheet").hidden = false;
}
function drawSubs(msg = "") {
  const g = S.g, sel = S.subSel, out = E.bench(g), spots = SPOTS[g.poss];
  const say = msg || (sel == null ? "Tap a player on the field. Then tap who takes her spot." : `Now tap who takes <b>${esc(g.lineup[sel].first)}</b>'s spot: someone on the bench, or a teammate to swap places.`);
  $("sheet").innerHTML = `<div class="sheet-in subs-in" role="dialog" aria-label="Substitutions">
    <div class="sheet-top"><h3>Substitutions</h3><button type="button" class="ghost" data-close>Done</button></div>
    <p class="read">${say}</p>
    <h4>On the field</h4><div class="team">${g.lineup.map((p, i) => playerRow(p, `data-sub-slot="${i}"`, spots[i], sel === i)).join("")}</div>
    <h4>On the bench</h4>${out.length ? `<div class="team">${out.map((p) => playerRow(p, `data-sub-id="${esc(p.id)}"`, "In", false)).join("")}</div>` : '<p class="quiet">Nobody is on the bench.</p>'}
    <p class="quiet">Your quarterback is also your own defender when the Visitors have the ball. Speed helps everywhere, Arm at quarterback, Hands for receivers, and Defense when the Visitors have the ball.</p>
    <button type="button" class="btn solid big" data-close>Back to the game</button></div>`;
}
// A tap in the substitutions sheet. Returns true if it was one (the sheet stays open).
function onSubTap(t) {
  const g = S.g;
  if (!t || (t.dataset.subSlot === undefined && t.dataset.subId === undefined)) return false;
  let did = false;
  if (t.dataset.subSlot !== undefined) {
    const slot = +t.dataset.subSlot;
    if (S.subSel == null) S.subSel = slot;
    else if (S.subSel === slot) S.subSel = null;
    else { did = E.swapSpots(g, S.subSel, slot); S.subSel = null; }
  } else if (S.subSel == null) { drawSubs("Tap a player on the field first. Then tap who comes in for her."); return true; }
  else { did = E.substitute(g, S.subSel, t.dataset.subId); S.subSel = null; }
  Snd.sfx(did ? "pick" : "tap");
  if (did) { S.lookKey = -1; S.key = ""; fresh = true; }
  drawSubs();
  return true;
}

// ---- Route picker ----
function routeSvg(role, id) {
  const [, , side] = { C: [0, 0, -1], X: [0, 0, -1], Y: [0, 0, -1], Z: [0, 0, 1] }[role];
  const pts = E.routePath(15, 0, side, id), far = pts[pts.length - 1];
  // Keep long routes inside the little picture.
  const k = Math.min(1, (E.ROUTES[id].stem ? 7 : 14) / Math.max(1, Math.hypot(far[0] - pts[pts.length - 2][0], far[1] - pts[pts.length - 2][1])));
  const a = pts[pts.length - 2], end = [a[0] + (far[0] - a[0]) * k, a[1] + (far[1] - a[1]) * k], line = [...pts.slice(0, -1), end];
  const px = (p) => `${(20 + (p[0] - 15) * 2.2).toFixed(1)},${(44 - p[1] * 2.2).toFixed(1)}`;
  return `<svg viewBox="0 0 40 48" aria-hidden="true"><path d="M2 44H38" stroke="#ffffff40"/><polyline points="${line.map(px).join(" ")}" fill="none" stroke="${COLOR[role]}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${px(end).split(",")[0]}" cy="${px(end).split(",")[1]}" r="3" fill="${COLOR[role]}"/><circle cx="20" cy="44" r="2.5" fill="#fff"/></svg>`;
}
function openSheet(role) {
  const g = S.g; if (g.mode !== "call" || g.poss !== "us") return;
  S.sheetRole = role;
  const tips = S.tips || !!S.guide;
  const o = g.play.off[IDX[role]], who = g.lineup[o.i], P = g.play;
  const d = P.def.find((x) => x.cover === o.i && (x.role === "CB" || !x.deep));
  const look = d ? d.look : null, good = look && role !== "C" ? E.goodRoutes(look, P.call.deep) : [];
  const list = role === "C" ? E.CENTER_ROUTES : E.ROUTE_IDS;
  let read = "";
  if (tips) read = role === "C"
    ? (d ? "A defender is up on her. Short throws to her are covered." : "Nobody is on the center. A short throw to her is safe, but the deep safety is waiting.")
    : `Her defender is <b>${E.lookWords(look)}</b>.${P.call.deep ? " A safety is deep in the middle." : " Nobody is deep in the middle."}`;
  $("sheet").innerHTML = `<div class="sheet-in" role="dialog" aria-label="Pick a route">
    <div class="sheet-top"><h3><i class="dot" style="background:${COLOR[role]}"></i>Route for ${esc(who.first)}</h3><button type="button" class="ghost" data-close>Close</button></div>
    ${read ? `<p class="read">${read}</p>` : ""}
    <button type="button" class="target" data-target="${role}" aria-pressed="${g.target === role}"><i>&#9733;</i><span><b>${g.target === role ? `${esc(who.first)} is your target` : `Throw to ${esc(who.first)}`}</b><small>${g.target === role ? "Tap to take the star off her." : "Your quarterback throws to her by herself as soon as she makes her cut. If a defender is all over her, she won't force it."}</small></span></button>
    <div class="routes">${list.map((id) => `<button type="button" data-route="${id}" data-for="${role}" aria-pressed="${g.routes[role] === id}">${routeSvg(role, id)}
      <span><b>${E.ROUTES[id].name}</b> ${tips && good.includes(id) ? '<em>Coach\'s pick</em>' : ""}<small>${E.ROUTES[id].how}</small></span></button>`).join("")}</div></div>`;
  $("sheet").hidden = false;
}
function onSheet(e) {
  const t = e.target.closest("button, a");
  if (onSubTap(t)) return;
  // In the practice, with the route picker open, only the route Coach asked for counts.
  if (S.guide && !S.paused && !(t && ((t.dataset.route && may("route:" + t.dataset.route)) || (t.dataset.target && may("target"))))) return;
  if (t && t.dataset.route) { E.setRoute(S.g, t.dataset.for, t.dataset.route); Snd.sfx("pick"); S.key = ""; }
  if (t && t.dataset.target) { E.setTarget(S.g, S.g.target === t.dataset.target ? null : t.dataset.target); Snd.sfx("pick"); S.key = ""; }
  if (t && t.id === "quit") { Snd.musicStop(); return; }
  if (t && t.getAttribute("role") === "switch") return;
  if (t || e.target === $("sheet")) { $("sheet").hidden = true; resume(); }
}

// ---- Panel under the field: changes with what is happening ----
const routeName = (role) => E.ROUTES[S.g.routes[role]].name;
// The four receivers. Before the snap a tap on a name picks her route; after the snap it throws to her.
// Your target wears a star and a gold edge. She is picked with the Target button in the corner of the field
// (targetHtml), not here: a small Target box under each name was too easy to miss with a thumb.
function chips(throwing, off) {
  const g = S.g;
  return `<div class="recv4${throwing ? " throw" : ""}">${ORDER.map((role, n) => {
    const who = g.lineup[IDX[role]], star = g.target === role;
    const name = `<button type="button" ${throwing ? `data-throw="${IDX[role]}"` : `data-role="${role}"`}${off ? " disabled" : ""}${star ? ` aria-label="${esc(who.first)}, your target, ${routeName(role)}"` : ""}><i>${esc(who.tag || String(n + 1))}</i><b>${star ? "&#9733; " : ""}${esc(who.first)}</b><span>${routeName(role)}</span></button>`;
    return `<div class="rc${star ? " tgt" : ""}" style="--c:${COLOR[role]}">${name}</div>`;
  }).join("")}</div>`;
}
// The Target button in the top right corner of the field, before the snap on offense. It says who your
// target is. A tap opens the list: the four receivers in the order they line up, and "nobody".
function targetHtml() {
  const g = S.g, cur = g.target, who = (role) => g.lineup[IDX[role]];
  const btn = `<button type="button" class="tgt-btn${cur ? " on" : ""}" id="tgt-btn" aria-haspopup="true" aria-expanded="${S.tgtOpen}"><i>${cur ? "&#9733;" : "&#9734;"}</i><span><small>Target</small><b>${cur ? esc(who(cur).first) : "Pick one"}</b></span><em>${S.tgtOpen ? "&#9650;" : "&#9660;"}</em></button>`;
  if (!S.tgtOpen) return btn;
  return `${btn}<div class="tgt-list" role="group" aria-label="Who gets the ball?"><p>Who should your quarterback throw to?</p>
    <div class="tgt-row">${ORDER.map((role, n) => `<button type="button" data-tgt="${role}" aria-pressed="${cur === role}" style="--c:${COLOR[role]}"><i>${esc(who(role).tag || String(n + 1))}</i><b>${cur === role ? "&#9733; " : ""}${esc(who(role).first)}</b></button>`).join("")}</div>
    <button type="button" class="tgt-none" data-tgt="" aria-pressed="${!cur}">${cur ? "" : "&#10003; "}Nobody: throw to whoever gets open</button></div>`;
}
function renderPanel() {
  const g = S.g, P = g.play, us = g.poss === "us", el = $("panel");
  $("s-us").textContent = g.score.us; $("s-them").textContent = g.score.them;
  $("side").textContent = us ? "Offense" : "Defense"; $("side").className = "side " + (us ? "o" : "d");
  $("down").textContent = E.downText(g);
  $("drive").textContent = S.guide ? "Practice" : `Drive ${E.driveNumber(g)}/${E.RULES.DRIVES}`;
  const st = gstep();
  // Between plays: bring someone in off the bench, or swap two spots. Not in the practice.
  const subs = S.guide || !E.bench(g).length && g.lineup.some((p) => !p.id) ? "" : '<button type="button" class="subs" id="subs">Subs</button>';
  $("clock").hidden = !(g.mode === "live" && P.phase === "pocket");
  // The team plan: one tap for the whole team. The one you chose is gold with a tick; the others are dimmed.
  // In the practice it is on show for the play that teaches it.
  const side = us ? "o" : "d", plans = !S.guide || S.guide.seg === 1;
  const top = (words) => `<div class="hintrow">${plans ? `<div class="plan" role="group" aria-label="Team plan"><span>Plan</span>${E.STYLE_IDS.map((id) => `<button type="button" data-style="${id}" aria-pressed="${g.style[side] === id}" title="${esc(E.STYLES[id][side])}">${g.style[side] === id ? "<i>&#10003;</i>" : ""}${E.STYLES[id].name}</button>`).join("")}</div>` : `<p class="hint">${words}</p>`}${subs}</div>`;
  const star = us && g.target ? g.lineup[IDX[g.target]].first : "";
  // While the ball is live there is one thing to do, and the panel says so in big letters. With the team
  // boost on it says that instead.
  const on = g.boost.left > 0;
  const tap = (words) => (on ? `<div class="tapnow on"><b>Team boost!</b><i>Everyone is faster</i><p>${us ? "Your receivers and your runner are faster until the bar runs down." : "Your whole defense is faster and reaches further for the flag until the bar runs down."}</p></div>`
    : `<div class="tapnow"><b>Tap the field!</b><i>Tap! Tap! Tap!</i><p>${words}</p></div>`);
  const fill = "Every tap fills the Boost bar. When it is full, your whole team gets the boost.";
  let h = "";
  S.hint = "";
  if (g.mode === "call" && us) {
    h = `${top("Tap a name to pick her route. Then snap.")}${chips(false)}
      <button type="button" class="btn solid big" id="snap">Snap the ball</button>`;
    S.hint = star ? `${star.slice(0, 10).toUpperCase()} GETS THE BALL. SNAP WHEN YOU ARE READY` : "TAP TARGET TO PICK A RECEIVER";
  } else if (g.mode === "call") {
    const job = (k, name, what) => `<button type="button" data-job="${k}" aria-pressed="${g.role === k}"><b>${name}</b><small>${what}</small></button>`;
    h = `${top("Visitors' ball. Pick your job on defense.")}
      <div class="seg">${job("safety", "Safety", "Start deep. Run to the ball when it is thrown.")}${job("rush", "Rusher", "Start 7 yards back. Chase the quarterback.")}</div>
      <button type="button" class="btn solid big" id="snap">Ready</button>`;
    S.hint = "PICK YOUR JOB AND YOUR PLAN. THEN TAP READY";
  } else if (g.mode === "live" && us) {
    if (P.phase === "run") h = tap(`She runs by herself. ${fill}`);
    else h = `<p class="hint"><b>${on ? "Team boost! Everyone is faster." : "Tap the field to fill the Boost bar!"}</b> ${P.phase === "air" ? "The ball is in the air…" : star ? `She throws to <b>&#9733; ${esc(star)}</b> after her cut.` : "She throws when someone gets open."}${P.phase === "pocket" && !S.guide ? " Or tap a name to throw now." : ""}</p>${chips(true, P.phase !== "pocket" || !!S.guide)}`;
    S.hint = on ? "" : "TAP THE FIELD TO FILL THE BOOST BAR!";
  } else if (g.mode === "live") {
    h = tap(`${P.phase === "run" ? "Your defender chases the girl with the ball by herself." : g.role === "rush" ? "Your rusher goes for the quarterback by herself." : "Your safety watches the quarterback and runs to the ball by herself."} ${fill}`);
    S.hint = on ? "" : "TAP THE FIELD TO FILL THE BOOST BAR!";
  } else if (g.mode === "dead") {
    const r = g.result;
    h = `<div class="result ${r.kind}"><h3>${esc(r.title)}</h3><p>${esc(r.ref)}</p>${r.tip && S.tips && !S.guide ? `<p class="tip"><b>Coach:</b> ${esc(r.tip)}</p>` : ""}
      <button type="button" class="btn solid big" id="next">${esc(st && st.button ? st.button(g) : r.button)}</button></div>`;
  } else if (g.mode === "xp") {
    h = `<p class="hint">Touchdown! Pick your extra point. It is one play.</p>
      <div class="seg"><button type="button" data-xp="1"><b>1 point</b><small>From the 5-yard line</small></button><button type="button" data-xp="2"><b>2 points</b><small>From the 10-yard line</small></button></div>`;
  }
  if (S.guide) S.hint = ""; // Coach is talking: no second line of help on the field
  el.innerHTML = h;
  el.className = "panel " + g.mode;
  // The Target button, in the top right corner of the field: before the snap, when you have the ball.
  const tgt = $("tgt"), showTgt = g.mode === "call" && us;
  if (!showTgt) S.tgtOpen = false;
  tgt.hidden = !showTgt;
  tgt.innerHTML = showTgt ? targetHtml() : "";
  view.setTop(showTgt ? $("tgt-btn").offsetHeight + 10 : 0); // the line of help on the field goes under it
  renderMoves(g);
  // On a short phone a tall panel reaches up over the bottom of the field: keep the move buttons clear of it.
  const lift = 6 + Math.max(0, el.offsetHeight - el.parentNode.clientHeight);
  $("specials").style.bottom = lift + "px";
  // The team's boost bar sits just above the move buttons.
  $("boostbar").style.bottom = ($("specials").offsetHeight ? $("specials").offsetHeight + lift : lift) + 10 + "px";
  view.setPad($("specials").offsetHeight ? $("specials").offsetHeight + lift : 0);
  if (g.mode !== "call" && !S.paused) $("sheet").hidden = true;
}
// Special moves for the side you are playing, each once a game. The buttons are built once for a side and
// then only changed, so a tap is never lost because a button was swapped out under the finger.
function renderMoves(g) {
  const el = $("specials"), P = g.play, us = g.poss === "us", live = g.mode === "live", late = live && P.phase !== "pocket" && P.phase !== "pre";
  // In the practice, only the moves Coach is teaching in this play are on show.
  const taught = S.guide ? [[], [], ["fire", "turbo"], ["dash"]][S.guide.seg] : null;
  const ids = g.mode === "call" || live ? E.SPECIAL_IDS.filter((id) => (E.SPECIALS[id].side === "o") === us && (!taught || taught.includes(id))) : [];
  if (el.dataset.ids !== ids.join()) {
    el.dataset.ids = ids.join();
    el.innerHTML = !ids.length ? "" : `<p class="sp-label" id="sp-label"></p><div class="sp-row">${ids.map((id) =>
      `<button type="button" data-sp="${id}" title="${esc(E.SPECIALS[id].what)}"><img src="${A.icon(id)}" alt="" width="28" height="28"><span><b>${E.SPECIALS[id].name}</b><small></small></span></button>`).join("")}</div>`;
  }
  if (!ids.length) return;
  let glowing = false;
  for (const b of el.querySelectorAll("button")) {
    const id = b.dataset.sp, lit = id === "fire" && P.armed.fire, can = E.canUse(g, id);
    const state = g.specials.us[id] < 1 ? "used" : lit ? "lit" : can ? "ready" : "wait";
    const when = id === "turbo" ? "After the catch" : late ? "Next play" : id === "fire" || id === "read" ? "Before the throw" : "After the snap";
    const say = state === "used" ? "Used" : state === "lit" ? "Lit for this pass" : state === "ready" ? (id === "fire" ? "Tap to light it" : "Tap to use") : when;
    if (b.className !== state) b.className = state;
    if (b.disabled !== !can) b.disabled = !can;
    const small = b.querySelector("small"); if (small.textContent !== say) small.textContent = say;
    glowing = glowing || state === "ready";
  }
  const label = $("sp-label"), fresh1 = S.movesNew && glowing, words = fresh1 ? "Tap a glowing button for a special move" : "Special moves · once a game each";
  if (label.textContent !== words) { label.textContent = words; label.className = "sp-label" + (fresh1 ? " new" : ""); }
}
const WORD = { td: "TOUCHDOWN!", int: "INTERCEPTED", incomplete: "INCOMPLETE", sack: "FLAG PULLED", clock: "7 SECONDS", down: "FLAG PULLED" };

// What just happened, turned into sound, a banner and sparks.
function react(g, was) {
  const P = g.play, L = S.last, us = g.poss === "us";
  if (was.mode === "call" && g.mode === "live") { Snd.sfx("hike"); Snd.musicMood(true); view.callOut("HIKE!", "#ffffff", 0.6); }
  if (was.phase === "pocket" && P.phase === "air") { L.fire = !!P.ball.fire; if (!L.fire) Snd.sfx("throw"); } // a Fire Pass roars when its panel closes
  if (was.phase === "air" && P.phase === "run") { Snd.sfx("catch"); view.burst("catch", P.carrier); }
  // A Fire Pass lands with a bang, caught or not.
  if (was.phase === "air" && P.phase !== "air" && L.fire) { L.fire = false; const at = P.carrier || P.ball.to; view.burst("fire", at); view.burst("boom", at); view.shake(0.4, 4); Snd.sfx("fireHit"); }
  if (g.mode === "live" && P.phase === "pocket") { const left = Math.ceil(E.RULES.CLOCK - P.t); if (left <= 3 && left !== L.tick) { L.tick = left; Snd.sfx("tick"); } } else L.tick = 0;
  if (was.mode === "live" && g.mode === "dead") {
    const r = g.result, good = r.kind === "td" || r.good, ours = good ? us : r.kind === "int" || r.kind === "sack" || r.how === "breakup" ? !us : false;
    const word = r.kind === "down" && r.how === "out" ? "OUT OF BOUNDS" : r.how === "away" ? "THROWN AWAY" : r.how === "long" ? "TOO FAR!" : r.end === "xp" ? (r.good ? "IT'S GOOD!" : "NO GOOD") : !us && r.kind === "int" ? "PICKED OFF!" : WORD[r.kind];
    view.banner(word, r.first ? "ACROSS MIDFIELD: 3 PLAYS TO SCORE" : r.end === "downs" ? "TURNOVER ON DOWNS" : r.end === "safety" ? "SAFETY: 2 POINTS" : "", ours ? GOLD : good || r.kind === "int" ? "#ff6b61" : "#ffffff", 1.8);
    Snd.musicMood(false);
    if (r.end === "xp") Snd.sfx(r.good ? "good" : "nogood");
    else if (r.kind === "td") { Snd.sfx("td"); view.cheer(3); if (us) view.party(); view.burst("boom", P.carrier); }
    else if (r.kind === "int") { Snd.sfx(us ? "int" : "pick6"); view.burst("catch", P.near); if (!us) view.cheer(2); }
    else if (r.kind === "incomplete") Snd.sfx("incomplete");
    else if (r.kind === "clock") Snd.sfx("whistleLong");
    else if (r.how === "out") { Snd.sfx("out"); Snd.sfx("whistle"); }
    else { Snd.sfx("flag"); view.burst("flag", r.kind === "sack" ? P.off[0] : P.carrier, A.TEAMS[us ? "rams" : "vis"].flag); if (!us) view.cheer(1.5); }
    if (r.first) Snd.sfx("first");
  }
  // Special moves that were just used wait in line for their comic panel (see frame()), and so does the
  // team boost for its own moment (teamBoost()).
  while (g.events.length) {
    const ev = g.events.shift();
    if (ev.id === "boost") S.boosts++; else S.cuts.push(ev);
    S.key = "";
  }
}
// The bar is full: everyone on your team gets the boost, and nobody should miss it. The play holds its
// breath for half a second while TEAM BOOST! bangs onto the screen and a ring bursts from under each of
// your players; then they all glow, with arrows over their heads, for as long as it lasts.
function teamBoost(g) {
  const P = g.play;
  Snd.sfx("boost");
  view.teamBoost();
  for (const p of g.poss === "us" ? P.off : P.def) view.burst("pep", p);
}

// A special move stops the play for a moment and gets a comic panel: the player doing it, close up, and
// the name of the move. Then the play goes on with the move in effect.
function startCut(g, ev) {
  const P = g.play, mine = ev.by === "us", theirs = (d) => S.looks.them[d ? (d.role === "CB" ? d.cover : d.role === "S" ? 1 : 0) : 1];
  let look, name = "Visitors";
  if (mine) { const i = ev.id === "turbo" && P.carrier ? P.carrier.i : 0; look = S.looks.us[i]; name = (g.lineup[i] || {}).first || "Rams"; }
  else look = ev.id === "turbo" && P.carrier ? S.looks.them[P.carrier.i] : ev.id === "dash" ? theirs(P.fx.dasher) : ev.id === "fire" || ev.id === "pump" ? S.looks.them[0] : S.looks.them[1];
  view.cutIn({ id: ev.id, mine, look: look || S.looks.them[0], name: name.slice(0, 10), title: E.SPECIALS[ev.id].name });
  Snd.duck(1.7); Snd.sfx(mine ? "cutin" : "cutinThem");
  S.cut = ev;
}
// The panel has closed: the move goes off, with its own sound and sparks.
function landCut(g, ev) {
  const P = g.play, mine = ev.by === "us";
  Snd.sfx(ev.id);
  if (ev.id === "freeze") for (const o of P.off.slice(1)) view.burst("ice", o);
  if (ev.id === "turbo" && P.carrier) view.burst("boom", P.carrier);
  if (ev.id === "dash" && P.fx.dasher) view.burst("flag", P.fx.dasher, "#8fe3ff");
  if (ev.id === "pump") view.burst("catch", P.off[0]);
  if (ev.id === "fire") view.burst("fire", P.off[0]);
  if (ev.id === "read" && mine && P.off[P.fx.read]) view.burst("catch", P.off[P.fx.read]);
}

function frame(now) {
  const g = S.g;
  if (!g || !cv || !cv.isConnected) return;
  raf = requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (S.lookKey !== g.idx) { S.lookKey = g.idx; makeLooks(); }
  // What the last frame saw. A tap between frames (Snap, a throw) changes the game too, so compare with that.
  const was = S.was || { mode: g.mode, phase: g.play.phase };
  if (!S.paused && !view.cutting) {
    if (S.hike && now >= S.hike) { S.hike = 0; E.snap(g); }
    if (!S.guide) { keysToInput(g); E.tick(g, dt); }
    else {
      // The practice goes one step of the play at a time, so that Coach can stop it at exactly the right moment.
      guideCheck(g);
      S.guide.acc = Math.min(0.1, S.guide.acc + dt);
      while (S.guide.acc >= E.STEP && g.mode === "live" && !gstep().hold) { S.guide.acc -= E.STEP; E.tick(g, E.STEP); guideCheck(g); }
      if (g.mode !== "live" || gstep().hold) S.guide.acc = 0;
    }
  }
  react(g, was);
  S.was = { mode: g.mode, phase: g.play.phase };
  if (!view.cutting) {
    if (S.cut) { landCut(g, S.cut); S.cut = null; }
    const ev = S.cuts.shift();
    if (ev && (g.mode === "live" || g.mode === "call")) startCut(g, ev);
    else {
      S.cuts.length = 0;
      // A boost set off by the last tap of a play is shown at the next snap, when it starts to count.
      if (S.boosts && g.boost.left <= 0) S.boosts = 0;
      if (S.boosts && g.mode === "live") { S.boosts = 0; teamBoost(g); }
    }
  }
  const P = g.play, key = [g.mode, g.poss, P.phase, g.idx, g.drive.down, g.drive.phase, g.role, P.armed.fire, S.tips, g.style.o, g.style.d, g.target, P.pick, S.tgtOpen, g.boost.left > 0, S.guide ? S.guide.i : -1, g.lineup.map((p) => p.id).join(), ...E.SPECIAL_IDS.map((id) => +E.canUse(g, id))].join("|");
  if (key !== S.key) { S.key = key; renderPanel(); }
  // The team's boost bar: how full it is, and glowing while the boost is on and the bar runs back down.
  const bar = Math.round(g.boost.bar * 100) + (g.boost.left > 0 ? "on" : "");
  if (bar !== S.bar) { S.bar = bar; $("boost-fill").style.height = g.boost.bar * 100 + "%"; $("boostbar").classList.toggle("on", g.boost.left > 0); }
  if (g.mode === "live" && P.phase === "pocket") $("clock-bar").style.width = Math.max(0, 100 * (1 - P.t / E.RULES.CLOCK)) + "%";
  const held = !!S.guide && !!gstep().hold;
  if (S.guide) guidePoint(g);
  view.draw(S, now / 1000, S.paused || view.cutting || held ? 0 : dt, fresh);
  fresh = false;
}

// ---- Final whistle ----
async function finish() {
  const g = S.g, r = E.summary(g);
  cancelAnimationFrame(raf); S.g = null; S.looks = null; S.at = "final";
  deal(); // new abilities for the next game
  Snd.musicStop(); Snd.sfx("whistleLong"); setTimeout(() => Snd.sfx(r.result), 500);
  const head = r.result === "win" ? "Rams win" : r.result === "loss" ? "Visitors win" : "It's a tie";
  const stat = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
  S.root.innerHTML = `<div class="home final">
    <header class="top">${TEAM_SITE}</header>
    <div class="title">${logoImg}<div><p class="over">Final score &middot; ${E.LEVELS[g.level].name}</p><h1>${head}</h1><p class="scoreline">Rams ${r.us} <i>:</i> ${r.them} Visitors</p></div></div>
    <section class="card"><h2>Your game</h2><div class="stats">
      ${stat(`${r.comp}/${r.att}`, "Passes completed")}${stat(r.att ? Math.round((100 * r.comp) / r.att) + "%" : "0%", "Completion rate")}${stat(r.yds, "Passing yards")}
      ${stat(r.td, "Touchdowns")}${stat(r.int, "Interceptions thrown")}${stat(r.pulls, "Flags you pulled")}${stat(r.sacks, "Quarterback flags")}${stat(r.picks, "Your interceptions")}${stat(r.breakups, "Passes knocked down")}</div>
      <p class="quiet" id="save-note">Saving your result…</p>
      ${levelHtml()}
      <button type="button" class="btn solid big" id="again">Play again</button>
      <button type="button" class="btn" id="home">Change players or look</button></section>
    ${S.visitor ? "" : `<section class="card"><h2>Leaderboard</h2><div id="board">${boardHtml(S.board)}</div></section>`}</div>`;
  $("again").onclick = play; $("home").onclick = home; wireLevels();
  window.scrollTo(0, 0);
  if (S.visitor) { $("save-note").outerHTML = visitorNote(); return; }
  try {
    const { breakups, result, ...body } = r;
    S.board = await api("/api/game", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const me = S.board.me;
    $("save-note").textContent = me ? `Saved. Your record is ${record(me)}${me.place ? `, number ${me.place} on the board` : ""}.` : "Saved.";
  } catch (err) {
    if ($("save-note")) $("save-note").textContent = `This result was not saved. ${err.message}`;
  }
  if ($("board")) $("board").innerHTML = boardHtml(S.board);
}
