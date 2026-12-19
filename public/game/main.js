// Rams Drive: the page side of the game. Takes taps, shows the panels, the results and the leaderboard.
// The rules and the play are in engine.js, the picture of the field in view.js, the pixel art in art.js and
// the sound in sound.js. These files are only sent to signed-in team members, and the names shown come
// from the roster on the server (/api/players), never from the code.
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

const S = { root: null, me: null, roster: [], board: null, g: null, qbId: "", tips: true, auto: true, key: "", hike: 0, down: false, paused: false, looks: null, lookKey: -1, hint: "", look: null, seed: 1, last: {}, cuts: [], cut: null, movesNew: true };
S.tips = store("rams-drive-tips") !== "off";
S.auto = store("rams-drive-auto") !== "off";
S.movesNew = store("rams-drive-moves") !== "used"; // nobody on this phone has tried a special move yet
try { S.look = JSON.parse(store("rams-drive-look") || "null"); } catch {}
if (!S.look || typeof S.look !== "object") S.look = { skin: Math.floor(Math.random() * A.SKINS.length), hair: Math.floor(Math.random() * 5), style: Math.floor(Math.random() * A.STYLES.length) };

export async function start(root, me) {
  S.root = root; S.me = me || {};
  S.visitor = !S.me.member;
  if (S.visitor) {
    S.roster = E.madeUpRoster(); S.board = null;
    S.qbId = S.roster[0].id;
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
  home();
}
// What a visitor sees where the leaderboard would be.
const visitorNote = () => !S.me.loginReady ? '<p class="quiet">You are playing with made-up players. The team\'s own squad and leaderboard are for Rams families.</p>'
  : S.me.signedIn ? `<p class="quiet">You're signed in, but your email isn't on the team's invite list yet, so you are playing with made-up players. Ask Coach to add it to play with the squad and get on the leaderboard.</p>`
  : '<p class="quiet">You are playing with made-up players. Rams families: <a href="/#play-signin">sign in</a> to play with our own squad and get on the leaderboard.</p>';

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
  <li><b>Snap, then throw.</b> After the snap the names turn into throw buttons: <b>tap a name to throw to her</b>. Auto QB, on to start, also throws to the first open receiver by herself.</li>
  <li><b>After the catch,</b> press and hold on the field where she should run, and slide your finger to steer.</li>
  <li><b>On defense,</b> press and hold on the field and your defender runs there. Reach the girl with the ball to pull her flag.</li>
  <li><b>Special moves</b> are the glowing gold buttons at the bottom of the field. Tap one when it glows. Each works <b>once a game</b>.</li></ol>`;
const MORE = `<p class="quiet">Want to throw every pass yourself? Switch Auto QB off, next to the Snap button. You can also drag the quarterback around behind the line to get away from the rusher.</p>`;

// The step-by-step tutorial: shown before the first game on this phone, and any time from the start screen
// or the Menu.
const moveRow = (id) => `<div class="tut-move"><img src="${A.icon(id)}" alt="" width="32" height="32"><p><b>${E.SPECIALS[id].name}</b> <i>${E.SPECIALS[id].when}</i><br>${E.SPECIALS[id].what}</p></div>`;
const TUTORIAL = [
  { title: "Your team has the ball", body: `<p>You are the <b>quarterback</b>, in the gold ring. Your four receivers stand on the line, each in her own colour, and their names are the four buttons under the field.</p>
    <p><b>Before the snap, tap a name</b> (or tap her on the field) and pick the route she runs.</p>
    <p class="tut-tip">Look at her defender first. <b>Backed off? Throw short. Up close? Run past her.</b> With Tips on, the routes that beat her defender say <em>Coach's pick</em>.</p>` },
  { title: "Snap and throw", body: `<p>Tap <b>Snap the ball</b>. The name buttons turn into big throw buttons: <b>tap a name to throw to her</b>. Tapping a receiver on the field throws to her too.</p>
    <p>You have <b>7 seconds</b> before the play is over, and a rusher is coming.</p>
    <p class="tut-tip"><b>Auto QB</b> is on to start: your quarterback dodges the rusher and throws to the first open receiver by herself, so good routes do the work. Switch it off next to the Snap button to throw every pass yourself.</p>` },
  { title: "Run after the catch", body: `<p>Once she catches it, <b>press and hold on the field where she should run</b>, and slide your finger to steer. A quick tap only points her for a moment: keep your finger down.</p>
    <p>Cut away from the defenders. Let go and she runs straight up the field.</p>
    <p class="tut-tip">Cross midfield in 4 downs, then you have 3 plays to score.</p>` },
  { title: "Play defense", body: `<p>When the Visitors have the ball, pick your job, <b>Safety</b> or <b>Rusher</b>, and tap <b>Ready</b>.</p>
    <p>Then <b>press and hold on the field</b>: your defender, in the gold ring, runs to your finger. Run to the ball when it's thrown to knock it down or catch it, or reach the girl with the ball to <b>pull her flag</b>.</p>` },
  { title: "Special moves", body: `<p>Each team gets each move <b>once a game</b>. A button at the bottom of the field <b>glows gold</b> when you can use it right now. The Visitors have the same six, so watch out.</p>
    <h4>On offense</h4>${["fire", "pump", "turbo"].map(moveRow).join("")}
    <h4>On defense</h4>${["dash", "freeze", "read"].map(moveRow).join("")}` },
];
function openTutorial(onClose = () => {}) {
  const old = $("tut"); if (old) old.remove();
  const el = document.createElement("div");
  el.className = "tut"; el.id = "tut";
  let at = 0;
  const show = () => {
    const st = TUTORIAL[at], lastStep = at === TUTORIAL.length - 1;
    el.innerHTML = `<div class="tut-in" role="dialog" aria-modal="true" aria-labelledby="tut-h">
      <div class="sheet-top"><span class="tut-step">How to play · ${at + 1} of ${TUTORIAL.length}</span><button type="button" class="ghost" data-tut="close">Skip</button></div>
      <h3 id="tut-h">${st.title}</h3><div class="tut-body">${st.body}</div>
      <div class="tut-dots" aria-hidden="true">${TUTORIAL.map((_, i) => `<i${i === at ? ' class="on"' : ""}></i>`).join("")}</div>
      <div class="tut-nav">${at ? '<button type="button" class="btn" data-tut="back">Back</button>' : "<span></span>"}<button type="button" class="btn solid" data-tut="${lastStep ? "close" : "next"}">${lastStep ? "Let's play" : "Next"}</button></div></div>`;
    const go = el.querySelector('[data-tut="next"], [data-tut="close"].solid'); if (go) go.focus();
  };
  el.addEventListener("click", (e) => {
    const t = e.target.closest("[data-tut]"); if (!t) return;
    Snd.sfx("tap");
    if (t.dataset.tut === "next") { at++; show(); }
    else if (t.dataset.tut === "back") { at--; show(); }
    else { el.remove(); store("rams-drive-help", "seen"); onClose(); }
  });
  document.body.appendChild(el);
  show();
}

const RULES_HTML = `<ol class="how">
  <li>A game is <b>3 drives for each team</b>. Every drive starts on the offense's own 5-yard line.</li>
  <li><b>4 downs to cross midfield, then 3 plays to score.</b></li>
  <li>The rusher starts <b>7 yards back</b>, and the quarterback has <b>7 seconds</b> to throw. She may not run across the line with the ball.</li>
  <li>Touchdown 6 points. Extra point: 1 from the 5-yard line or 2 from the 10.</li></ol>`;

function home() {
  S.g = null; Snd.musicStop();
  const opts = S.roster.map((p) => `<option value="${esc(p.id)}"${p.id === S.qbId ? " selected" : ""}>${esc(p.first + (p.last ? " " + p.last : ""))}</option>`).join("");
  const pick = (id, label, names, val) => `<label>${label}<select id="${id}">${names.map((n, i) => `<option value="${i}"${i === val ? " selected" : ""}>${n}</option>`).join("")}</select></label>`;
  S.root.innerHTML = `<div class="home">
    <header class="top">${TEAM_SITE}</header>
    <div class="title">${logoImg}<div><h1>Rams Drive</h1><p>Flag football the way our league plays it. Call the routes, read the defense, pull the flag.</p></div></div>
    <section class="card">
      ${opts ? `<label for="qb">Who are you playing as?</label><select id="qb">${opts}</select>` : ""}
      <div class="lookrow"><canvas id="look" width="240" height="162" aria-label="Your player"></canvas>
        <div class="lookpick">${pick("l-style", "Hair", A.STYLE_NAMES, S.look.style)}${pick("l-hair", "Hair colour", A.HAIR_NAMES, S.look.hair)}${pick("l-skin", "Skin tone", A.SKINS.map((_, i) => "Tone " + (i + 1)), S.look.skin)}</div></div>
      <button type="button" class="btn solid big" id="go">Play a game</button>
      <p class="quiet">The game has music and sound. You can switch it off in the Menu.</p>
      ${S.visitor ? visitorNote() : S.board && S.board.canSave === false ? '<p class="quiet">Guests can play, but their results are not saved on the leaderboard.</p>' : ""}
    </section>
    <section class="card"><h2>How to play</h2>${HOW}${MORE}<button type="button" class="btn" id="tutorial">Show me step by step</button></section>
    <section class="card"><h2>The rules</h2>${RULES_HTML}
      <div class="moves">${E.SPECIAL_IDS.map((id) => `<p><b>${E.SPECIALS[id].name}</b> <i>${E.SPECIALS[id].side === "o" ? "offense" : "defense"}</i><br>${E.SPECIALS[id].what}</p>`).join("")}</div></section>
    ${S.visitor ? "" : `<section class="card"><h2>Leaderboard</h2>${boardHtml(S.board)}</section>`}
  </div>`;
  const qb = $("qb");
  const drawLook = () => {
    const x = $("look").getContext("2d"), me = S.roster.find((p) => p.id === S.qbId), look = { team: "rams", ...S.look, n: me ? me.n : null };
    x.imageSmoothingEnabled = false; x.fillStyle = "#378c48"; x.fillRect(0, 0, 240, 162); x.fillStyle = "#3f9a4f"; x.fillRect(0, 0, 240, 81);
    [["front", "idle"], ["back", "qb"], ["side", "run"]].forEach(([v, p], i) => x.drawImage(A.player(look, v, p, 0), i * 80 - 20, 0, 120, 162));
  };
  if (qb) qb.onchange = () => { S.qbId = qb.value; store("rams-drive-qb", S.qbId); drawLook(); };
  for (const k of ["style", "hair", "skin"]) $("l-" + k).onchange = (e) => { S.look[k] = +e.target.value; store("rams-drive-look", JSON.stringify(S.look)); drawLook(); };
  drawLook();
  $("go").onclick = play;
  $("tutorial").onclick = () => { Snd.unlock(); openTutorial(); };
}

// ---- Game screen ----
let cv, view, last = 0, raf = 0, fresh = true;

function play() {
  Snd.unlock(); Snd.musicStart(); Snd.musicMood(false);
  S.seed = (Date.now() ^ (Math.random() * 2 ** 31)) >>> 0;
  S.g = E.createGame({ seed: S.seed, roster: S.roster, qbId: S.qbId, auto: S.auto });
  S.root.innerHTML = `<div class="game">
    <header class="hud"><button type="button" class="menu" id="menu" aria-haspopup="dialog">&#9776; Menu</button>
      <div class="score"><b>RAMS</b><span id="s-us">0</span><i>:</i><span id="s-them">0</span><b>VISITORS</b></div></header>
    <div class="downbar"><span class="side" id="side"></span><span id="down"></span><span class="drive" id="drive"></span></div>
    <div class="fieldwrap" id="wrap"><canvas id="field" aria-label="The field"></canvas>
      <div class="clock" id="clock" hidden><i id="clock-bar"></i><span>7 seconds to throw</span></div>
      <div class="specials" id="specials"></div></div>
    <div class="panelwrap"><div class="panel" id="panel"></div></div>
    <div class="sheet" id="sheet" hidden></div>
  </div>`;
  cv = $("field");
  const logo = LOGO_SRC ? Object.assign(new Image(), { src: LOGO_SRC }) : null;
  view = createView(cv, { logo });
  $("menu").onclick = () => openMenu();
  cv.addEventListener("pointerdown", onDown); cv.addEventListener("pointermove", onMove);
  for (const ev of ["pointerup", "pointercancel", "pointerleave"]) cv.addEventListener(ev, onUp);
  $("panel").addEventListener("click", onPanel);
  $("sheet").addEventListener("click", onSheet);
  $("specials").addEventListener("click", (e) => {
    const t = e.target.closest("button"); if (!t || !S.g || S.paused) return;
    Snd.unlock();
    if (!E.useSpecial(S.g, t.dataset.sp)) return;
    if (t.dataset.sp === "fire") Snd.sfx(S.g.play.armed.fire ? "fireOn" : "tap");
    if (S.movesNew) { S.movesNew = false; store("rams-drive-moves", "used"); }
    S.key = "";
  });
  addEventListener("resize", resize);
  if (window.ResizeObserver) new ResizeObserver(resize).observe($("wrap"));
  addEventListener("keydown", onKey); addEventListener("keyup", onKey);
  resize();
  S.key = ""; S.hike = 0; S.lookKey = -1; S.looks = null; S.paused = false; S.last = {}; S.cuts = []; S.cut = null; S.was = null; fresh = true;
  last = performance.now();
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(frame);
  if (store("rams-drive-help") !== "seen") { S.paused = true; openTutorial(resume); }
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
function onDown(e) {
  const g = S.g; if (!g || S.paused) return;
  e.preventDefault(); Snd.unlock();
  if (view.cutting) return; // the play is stopped while a special move's panel is up
  S.down = true;
  try { cv.setPointerCapture(e.pointerId); } catch {}
  const p = view.ground(e.clientX, e.clientY), P = g.play, recv = () => view.nearestOnScreen(e.clientX, e.clientY, P.off.slice(1));
  if (g.poss === "us") {
    if (g.mode === "call") { if (p && p.y > P.los - 2.5) openSheet(recv().role); }
    else if (g.mode === "live" && P.phase === "pocket") {
      // Behind the line: move the quarterback there. Past the line: throw to the receiver nearest the tap.
      if (p && p.y < P.los - 0.5) g.input.qb = p; else if (E.throwTo(g, recv().i)) S.key = "";
    } else if (g.mode === "live" && P.phase === "run") g.input.steer = p;
  } else if (g.mode === "live") g.input.move = p || g.input.move;
}
function onMove(e) {
  const g = S.g; if (!g || !S.down || g.mode !== "live" || S.paused || view.cutting) return;
  const p = view.ground(e.clientX, e.clientY); if (!p) return;
  if (g.poss === "us") { if (g.play.phase === "run") g.input.steer = p; else if (g.play.phase === "pocket" && g.input.qb) g.input.qb = p; }
  else g.input.move = p;
}
function onUp() {
  S.down = false;
  if (S.g) S.g.input.steer = S.g.input.qb = null; // let go and she runs straight; your defender keeps going to the last spot
}
const held = {};
function onKey(e) {
  const g = S.g; if (!g || !cv || !cv.isConnected || S.paused) return;
  if (e.type === "keydown") { const n = "1234".indexOf(e.key); if (n >= 0 && g.poss === "us" && g.mode === "live" && !view.cutting) E.throwTo(g, IDX[ORDER[n]]); }
  if (e.key.startsWith("Arrow")) { held[e.key] = e.type === "keydown"; e.preventDefault(); }
}
// Arrow keys move the quarterback (or your defender) on a computer.
function keysToInput(g) {
  const dx = (held.ArrowRight ? 1 : 0) - (held.ArrowLeft ? 1 : 0), dy = (held.ArrowUp ? 1 : 0) - (held.ArrowDown ? 1 : 0);
  if (S.down || g.mode !== "live") return;
  const P = g.play, us = g.poss === "us", who = us ? (P.phase === "run" ? P.carrier : P.off[0]) : P.def.find((d) => d.human);
  const to = dx || dy ? { x: who.x + dx * 4 * (us ? 1 : -1), y: who.y + dy * 4 * (us ? 1 : -1) } : null;
  if (us && P.phase === "pocket") g.input.qb = to; else if (us && P.phase === "run") g.input.steer = to; else if (!us && to) g.input.move = to;
}
function onPanel(e) {
  const g = S.g, t = e.target.closest("button"); if (!t || !g) return;
  Snd.unlock();
  if (t.dataset.role) { Snd.sfx("tap"); openSheet(t.dataset.role); }
  else if (t.dataset.throw) { if (!view.cutting) E.throwTo(g, +t.dataset.throw); }
  else if (t.dataset.job) { Snd.sfx("pick"); E.setRole(g, t.dataset.job); S.key = ""; }
  else if (t.dataset.xp) { Snd.sfx("pick"); E.chooseXp(g, +t.dataset.xp); fresh = true; }
  else if (t.id === "auto") setAuto(!S.auto);
  else if (t.id === "snap") {
    if (g.poss === "us") E.snap(g);
    else if (!S.hike) { S.hike = performance.now() + 900; t.disabled = true; t.textContent = "Set…"; }
  } else if (t.id === "next") { Snd.sfx("tap"); E.next(g); view.clear(); fresh = true; if (g.mode === "over") finish(); }
}
function setAuto(on) {
  S.auto = on; store("rams-drive-auto", on ? "on" : "off");
  if (S.g) E.setAuto(S.g, on);
  Snd.sfx("pick"); S.key = "";
}

// ---- Menu: sound, tips, Auto QB, how to play, quit. The game waits while it is open. ----
const resume = () => { S.paused = false; last = performance.now(); };
function openMenu() {
  S.paused = true;
  const sw = (id, name, on, what) => `<button type="button" class="switch" id="${id}" role="switch" aria-checked="${on}"><span><b>${name}</b><small>${what}</small></span><i>${on ? "On" : "Off"}</i></button>`;
  $("sheet").innerHTML = `<div class="sheet-in menu-in" role="dialog" aria-label="Menu">
    <div class="sheet-top"><h3>Menu</h3><button type="button" class="ghost" data-close>Close</button></div>
    <div class="switches">${sw("m-sound", "Sound", Snd.soundOn(), "Music and sound effects")}${sw("m-auto", "Auto QB", S.auto, "She dodges and throws by herself")}${sw("m-tips", "Tips", S.tips, "Coach's reads and hints")}</div>
    <h3 class="sub">How to play</h3>
    ${HOW}
    <button type="button" class="btn" id="m-tut">Show me step by step</button>
    <button type="button" class="btn solid big" data-close>Back to the game</button>
    <a class="btn" href="${QUIT_HREF}" id="quit">Quit this game</a></div>`;
  $("sheet").hidden = false;
  const flipSw = (id, now) => { const b = $(id); b.setAttribute("aria-checked", now); b.querySelector("i").textContent = now ? "On" : "Off"; };
  $("m-sound").onclick = () => { Snd.setSound(!Snd.soundOn()); flipSw("m-sound", Snd.soundOn()); Snd.sfx("pick"); };
  $("m-auto").onclick = () => { setAuto(!S.auto); flipSw("m-auto", S.auto); };
  $("m-tips").onclick = () => { S.tips = !S.tips; store("rams-drive-tips", S.tips ? "on" : "off"); flipSw("m-tips", S.tips); S.key = ""; };
  $("m-tut").onclick = (e) => { e.stopPropagation(); $("sheet").hidden = true; openTutorial(resume); };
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
  const o = g.play.off[IDX[role]], who = g.lineup[o.i], P = g.play;
  const d = P.def.find((x) => x.cover === o.i && (x.role === "CB" || !x.deep));
  const look = d ? d.look : null, good = look && role !== "C" ? E.goodRoutes(look, P.call.deep) : [];
  const list = role === "C" ? E.CENTER_ROUTES : E.ROUTE_IDS;
  let read = "";
  if (S.tips) read = role === "C"
    ? (d ? "A defender is up on her. Short throws to her are covered." : "Nobody is on the center. A short throw to her is safe, but the deep safety is waiting.")
    : `Her defender is <b>${E.lookWords(look)}</b>.${P.call.deep ? " A safety is deep in the middle." : " Nobody is deep in the middle."}`;
  $("sheet").innerHTML = `<div class="sheet-in" role="dialog" aria-label="Pick a route">
    <div class="sheet-top"><h3><i class="dot" style="background:${COLOR[role]}"></i>Route for ${esc(who.first)}</h3><button type="button" class="ghost" data-close>Close</button></div>
    ${read ? `<p class="read">${read}</p>` : ""}
    <div class="routes">${list.map((id) => `<button type="button" data-route="${id}" data-for="${role}" aria-pressed="${g.routes[role] === id}">${routeSvg(role, id)}
      <span><b>${E.ROUTES[id].name}</b> ${S.tips && good.includes(id) ? '<em>Coach\'s pick</em>' : ""}<small>${E.ROUTES[id].how}</small></span></button>`).join("")}</div></div>`;
  $("sheet").hidden = false;
}
function onSheet(e) {
  const t = e.target.closest("button, a");
  if (t && t.dataset.route) { E.setRoute(S.g, t.dataset.for, t.dataset.route); Snd.sfx("pick"); S.key = ""; }
  if (t && t.id === "quit") { Snd.musicStop(); return; }
  if (t && t.getAttribute("role") === "switch") return;
  if (t || e.target === $("sheet")) { $("sheet").hidden = true; resume(); }
}

// ---- Panel under the field: changes with what is happening ----
const routeName = (role) => E.ROUTES[S.g.routes[role]].name;
function chips(throwing, off) {
  const g = S.g;
  return `<div class="recv4${throwing ? " throw" : ""}">${ORDER.map((role, n) => {
    const who = g.lineup[IDX[role]];
    return `<button type="button" ${throwing ? `data-throw="${IDX[role]}"` : `data-role="${role}"`} style="--c:${COLOR[role]}"${off ? " disabled" : ""}><i>${esc(who.tag || String(n + 1))}</i><b>${esc(who.first)}</b><span>${routeName(role)}</span></button>`;
  }).join("")}</div>`;
}
function renderPanel() {
  const g = S.g, P = g.play, us = g.poss === "us", el = $("panel");
  $("s-us").textContent = g.score.us; $("s-them").textContent = g.score.them;
  $("side").textContent = us ? "Offense" : "Defense"; $("side").className = "side " + (us ? "o" : "d");
  $("down").textContent = E.downText(g);
  $("drive").textContent = `Drive ${E.driveNumber(g)}/${E.RULES.DRIVES}`;
  $("clock").hidden = !(g.mode === "live" && P.phase === "pocket");
  let h = "";
  S.hint = "";
  if (g.mode === "call" && us) {
    h = `<p class="hint">Tap a name to pick her route. Then snap.</p>${chips(false)}
      <div class="snaprow"><button type="button" class="autoqb" id="auto" role="switch" aria-checked="${S.auto}"><b>Auto QB</b><i>${S.auto ? "On" : "Off"}</i></button><button type="button" class="btn solid big" id="snap">Snap the ball</button></div>`;
    S.hint = "TAP A PLAYER TO PICK HER ROUTE";
  } else if (g.mode === "call") {
    const job = (k, name, what) => `<button type="button" data-job="${k}" aria-pressed="${g.role === k}"><b>${name}</b><small>${what}</small></button>`;
    h = `<p class="hint">Visitors' ball. Pick your job on defense.</p>
      <div class="seg">${job("safety", "Safety", "Start deep. Run to the ball when it is thrown.")}${job("rush", "Rusher", "Start 7 yards back. Chase the quarterback.")}</div>
      <button type="button" class="btn solid big" id="snap">Ready</button>`;
  } else if (g.mode === "live" && us) {
    if (P.phase === "run") { h = `<p class="hint big">Press and hold where she should run.<br>Cut away from the defenders.</p>`; S.hint = "PRESS AND HOLD WHERE SHE SHOULD RUN"; }
    else {
      h = `<p class="hint">${P.phase === "air" ? "The ball is in the air…" : S.auto ? "Auto QB throws when someone gets open. Or tap a name now." : "Tap a name to throw to her. Drag behind the line to move."}</p>${chips(true, P.phase !== "pocket")}`;
      if (P.phase === "pocket") S.hint = S.auto ? "AUTO QB IS LOOKING FOR AN OPEN RECEIVER" : "TAP A NAME BELOW TO THROW";
    }
  } else if (g.mode === "live") {
    h = `<p class="hint big">Press and hold on the field and you run there.<br>${P.phase === "run" ? "Get to the girl with the ball and pull her flag." : g.role === "rush" ? "Get to the quarterback before she throws." : "Watch the quarterback. Run to the ball when she throws."}</p>`;
    S.hint = P.phase === "run" ? "GET TO HER AND PULL THE FLAG" : "PRESS AND HOLD WHERE YOU WANT TO RUN";
  } else if (g.mode === "dead") {
    const r = g.result;
    h = `<div class="result ${r.kind}"><h3>${esc(r.title)}</h3><p>${esc(r.ref)}</p>${r.tip && S.tips ? `<p class="tip"><b>Coach:</b> ${esc(r.tip)}</p>` : ""}
      <button type="button" class="btn solid big" id="next">${esc(r.button)}</button></div>`;
  } else if (g.mode === "xp") {
    h = `<p class="hint">Touchdown! Pick your extra point. It is one play.</p>
      <div class="seg"><button type="button" data-xp="1"><b>1 point</b><small>From the 5-yard line</small></button><button type="button" data-xp="2"><b>2 points</b><small>From the 10-yard line</small></button></div>`;
  }
  el.innerHTML = h;
  el.className = "panel " + g.mode;
  renderMoves(g);
  // On a short phone a tall panel reaches up over the bottom of the field: keep the move buttons clear of it.
  const lift = 6 + Math.max(0, el.offsetHeight - el.parentNode.clientHeight);
  $("specials").style.bottom = lift + "px";
  view.setPad($("specials").offsetHeight ? $("specials").offsetHeight + lift : 0);
  if (g.mode !== "call" && !S.paused) $("sheet").hidden = true;
}
// Special moves for the side you are playing, each once a game. The buttons are built once for a side and
// then only changed, so a tap is never lost because a button was swapped out under the finger.
function renderMoves(g) {
  const el = $("specials"), P = g.play, us = g.poss === "us", live = g.mode === "live", late = live && P.phase !== "pocket" && P.phase !== "pre";
  const ids = g.mode === "call" || live ? E.SPECIAL_IDS.filter((id) => (E.SPECIALS[id].side === "o") === us) : [];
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
    const word = r.kind === "down" && r.how === "out" ? "OUT OF BOUNDS" : r.end === "xp" ? (r.good ? "IT'S GOOD!" : "NO GOOD") : !us && r.kind === "int" ? "PICKED OFF!" : WORD[r.kind];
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
  // Special moves that were just used wait in line for their comic panel (see frame()).
  while (g.events.length) { S.cuts.push(g.events.shift()); S.key = ""; }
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
    keysToInput(g);
    E.tick(g, dt);
  }
  react(g, was);
  S.was = { mode: g.mode, phase: g.play.phase };
  if (!view.cutting) {
    if (S.cut) { landCut(g, S.cut); S.cut = null; }
    const ev = S.cuts.shift();
    if (ev && (g.mode === "live" || g.mode === "call")) startCut(g, ev); else S.cuts.length = 0;
  }
  const P = g.play, key = [g.mode, g.poss, P.phase, g.idx, g.drive.down, g.drive.phase, g.role, P.armed.fire, S.auto, S.tips, ...E.SPECIAL_IDS.map((id) => +E.canUse(g, id))].join("|");
  if (key !== S.key) { S.key = key; renderPanel(); }
  if (g.mode === "live" && P.phase === "pocket") $("clock-bar").style.width = Math.max(0, 100 * (1 - P.t / E.RULES.CLOCK)) + "%";
  view.draw(S, now / 1000, S.paused || view.cutting ? 0 : dt, fresh);
  fresh = false;
}

// ---- Final whistle ----
async function finish() {
  const g = S.g, r = E.summary(g);
  cancelAnimationFrame(raf); S.g = null; S.looks = null;
  Snd.musicStop(); Snd.sfx("whistleLong"); setTimeout(() => Snd.sfx(r.result), 500);
  const head = r.result === "win" ? "Rams win" : r.result === "loss" ? "Visitors win" : "It's a tie";
  const stat = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
  S.root.innerHTML = `<div class="home final">
    <header class="top">${TEAM_SITE}</header>
    <div class="title">${logoImg}<div><p class="over">Final score</p><h1>${head}</h1><p class="scoreline">Rams ${r.us} <i>:</i> ${r.them} Visitors</p></div></div>
    <section class="card"><h2>Your game</h2><div class="stats">
      ${stat(`${r.comp}/${r.att}`, "Passes completed")}${stat(r.att ? Math.round((100 * r.comp) / r.att) + "%" : "0%", "Completion rate")}${stat(r.yds, "Passing yards")}
      ${stat(r.td, "Touchdowns")}${stat(r.int, "Interceptions thrown")}${stat(r.pulls, "Flags you pulled")}${stat(r.sacks, "Quarterback flags")}${stat(r.picks, "Your interceptions")}${stat(r.breakups, "Passes knocked down")}</div>
      <p class="quiet" id="save-note">Saving your result…</p>
      <button type="button" class="btn solid big" id="again">Play again</button>
      <button type="button" class="btn" id="home">Change player or look</button></section>
    ${S.visitor ? "" : `<section class="card"><h2>Leaderboard</h2><div id="board">${boardHtml(S.board)}</div></section>`}</div>`;
  $("again").onclick = play; $("home").onclick = home;
  window.scrollTo(0, 0);
  if (S.visitor) { $("save-note").outerHTML = visitorNote(); return; }
  if (S.board && S.board.canSave === false) { $("save-note").textContent = "Guests can play, but their results are not saved on the leaderboard."; return; }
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
