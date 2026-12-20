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

const S = { root: null, me: null, roster: [], board: null, g: null, qbId: "", tips: true, auto: true, key: "", hike: 0, down: false, paused: false, looks: null, lookKey: -1, hint: "", look: null, seed: 1, last: {}, cuts: [], cut: null, movesNew: true, five: [], guide: null, practiced: false, subSel: null, slotSel: null, sheetRole: "" };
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
  <li><b>Team plan.</b> Safe, Balanced or Bold sets all four routes with one tap: short and sure, a mix, or deep for the big play. You can still change any one route afterwards. On defense the plan tells your teammates to back off or play up close.</li>
  <li><b>Pick a target.</b> In the route picker, tap <b>&#9733; Throw to her</b>, and your quarterback throws to her by herself as soon as she makes her cut. If a defender is all over her, the quarterback won't force it: Auto QB looks for someone else, or you tap a name.</li>
  <li><b>Snap, then throw.</b> After the snap the names turn into throw buttons: <b>tap a name to throw to her</b>. Auto QB, on to start, also throws to the first open receiver by herself.</li>
  <li><b>After the catch,</b> press and hold on the field where she should run, and slide your finger to steer.</li>
  <li><b>On defense,</b> press and hold on the field and your defender runs there. Reach the girl with the ball to pull her flag.</li>
  <li><b>Boost.</b> While the ball is live, <b>tap the round Boost button again and again</b>. Every tap gives your player a burst of speed and fills the team's boost bar at the side of the field. When the bar is full, your whole team is faster for a few seconds.</li>
  <li><b>Special moves</b> are the glowing gold buttons at the bottom of the field. Tap one when it glows. Each works <b>once a game</b>.</li>
  <li><b>Subs.</b> Between plays, tap Subs to bring someone in off the bench or swap two players' spots.</li></ol>`;
const MORE = `<p class="quiet">Want to throw every pass yourself? Switch Auto QB off, next to the Snap button. You can also drag the quarterback around behind the line to get away from the rusher. She may not run across the line with the ball, and once it is thrown you run the receiver who catches it.</p>`;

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
const abHtml = (a) => `<span class="abils">${E.ABILITY_IDS.map((k) => `<span title="${E.ABILITIES[k].name}: ${a[k]} of 5"><small>${E.ABILITIES[k].short}</small><u>${[1, 2, 3, 4, 5].map((n) => `<i${n <= a[k] ? ' class="on"' : ""}></i>`).join("")}</u></span>`).join("")}</span>`;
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

function home() {
  S.g = null; S.guide = null; S.slotSel = null; Snd.musicStop();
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
      ${S.visitor ? visitorNote() : S.board && S.board.canSave === false ? '<p class="quiet">Guests can play, but their results are not saved on the leaderboard.</p>' : ""}
    </section>
    <section class="card"><h2>How to play</h2>${HOW}${MORE}</section>
    <section class="card"><h2>The rules</h2>${RULES_HTML}
      <div class="moves">${E.SPECIAL_IDS.map((id) => `<p><b>${E.SPECIALS[id].name}</b> <i>${E.SPECIALS[id].side === "o" ? "offense" : "defense"}</i><br>${E.SPECIALS[id].what}</p>`).join("")}</div>
      <h3 class="sub">Abilities</h3>
      <div class="moves">${E.ABILITY_IDS.map((k) => `<p><b>${E.ABILITIES[k].name}</b> <i>${E.ABILITIES[k].short}</i><br>${E.ABILITIES[k].what}</p>`).join("")}</div></section>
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
  drawLook(); drawTeam();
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
  Snd.unlock(); Snd.musicStart(); Snd.musicMood(false);
  S.seed = (Date.now() ^ (Math.random() * 2 ** 31)) >>> 0;
  fixFive(true);
  // In the practice everybody is average, so that each play goes the way Coach says it will.
  S.g = E.createGame({ seed: S.seed, roster: S.guide ? S.roster.map(({ a, ...p }) => p) : S.roster, qbId: S.qbId, auto: S.guide ? false : S.auto, five: S.five });
  S.root.innerHTML = `<div class="game">
    <header class="hud"><button type="button" class="menu" id="menu" aria-haspopup="dialog">&#9776; Menu</button>
      <div class="score"><b>RAMS</b><span id="s-us">0</span><i>:</i><span id="s-them">0</span><b>VISITORS</b></div></header>
    <div class="downbar"><span class="side" id="side"></span><span id="down"></span><span class="drive" id="drive"></span></div>
    <div class="fieldwrap" id="wrap"><canvas id="field" aria-label="The field"></canvas>
      <div class="clock" id="clock" hidden><i id="clock-bar"></i><span>7 seconds to throw</span></div>
      <div class="boostbar" id="boostbar" aria-hidden="true"><span>BOOST</span><i id="boost-fill"></i></div>
      <button type="button" class="hustle" id="hustle" hidden aria-label="Boost. Tap again and again."><b>BOOST</b><small>Tap! Tap!</small></button>
      <div class="specials" id="specials"></div></div>
    <div class="panelwrap"><div class="panel" id="panel"></div></div>
    <div class="sheet" id="sheet" hidden></div>
    <div class="coach" id="coach" role="status" hidden><b>Coach</b><p></p><small></small></div>
    <i class="g-arrow" id="g-arrow" hidden></i><i class="g-spot" id="g-spot" hidden><b>Hold here</b></i>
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
    if (!E.canUse(S.g, t.dataset.sp) || !may("sp:" + t.dataset.sp)) return;
    if (!E.useSpecial(S.g, t.dataset.sp)) return;
    if (t.dataset.sp === "fire") Snd.sfx(S.g.play.armed.fire ? "fireOn" : "tap");
    if (S.movesNew) { S.movesNew = false; store("rams-drive-moves", "used"); }
    S.key = "";
  });
  // The Boost button counts every press, also while another finger is steering on the field.
  $("hustle").addEventListener("pointerdown", (e) => { e.preventDefault(); onHustle(); });
  $("hustle").addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) { e.preventDefault(); e.stopPropagation(); onHustle(); } });
  $("hustle").addEventListener("contextmenu", (e) => e.preventDefault());
  addEventListener("resize", resize);
  if (window.ResizeObserver) new ResizeObserver(resize).observe($("wrap"));
  addEventListener("keydown", onKey); addEventListener("keyup", onKey);
  resize();
  S.key = ""; S.hike = 0; S.lookKey = -1; S.looks = null; S.paused = false; S.last = {}; S.cuts = []; S.cut = null; S.was = null; S.bar = ""; fresh = true;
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
function onDown(e) {
  const g = S.g; if (!g || S.paused) return;
  e.preventDefault(); Snd.unlock();
  if (view.cutting) return; // the play is stopped while a special move's panel is up
  S.down = true;
  try { cv.setPointerCapture(e.pointerId); } catch {}
  const p = view.ground(e.clientX, e.clientY), P = g.play, recv = () => view.nearestOnScreen(e.clientX, e.clientY, P.off.slice(1));
  if (g.poss === "us") {
    if (g.mode === "call") { if (p && p.y > P.los - 2.5 && may("role:" + recv().role)) openSheet(recv().role); }
    else if (g.mode === "live" && P.phase === "pocket") {
      // Behind the line: move the quarterback there. Past the line: throw to the receiver nearest the tap.
      if (p && p.y < P.los - 0.5) { if (may("qb")) g.input.qb = p; } else if (may("throw:" + recv().i) && E.throwTo(g, recv().i)) S.key = "";
    } else if (g.mode === "live" && P.phase === "run") { if (may("field")) g.input.steer = p; }
  } else if (g.mode === "live" && may("field")) g.input.move = p || g.input.move;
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
// A tap on the Boost button: a burst for your own player, and the team's bar fills. The button jumps and
// flashes on every tap, and the note climbs with the bar.
function onHustle() {
  const g = S.g; if (!g || S.paused || view.cutting) return;
  Snd.unlock();
  if (!E.hustle(g)) return;
  const b = $("hustle"), bar = $("boostbar");
  for (const el of [b, bar]) { el.classList.remove("hit"); void el.offsetWidth; el.classList.add("hit"); }
  Snd.sfx("hustle", g.boost.left > 0 ? 1 : g.boost.bar);
  const who = g.poss === "us" ? g.play.carrier || g.play.off[0] : g.play.def.find((d) => d.human);
  if (who) view.burst("pep", who);
}
// Is the Boost button on show? In the practice, only once Coach has got to it.
const hustleOn = (g) => g.mode === "live" && (!S.guide || S.guide.i >= GUIDE_BOOST);
const held = {};
function onKey(e) {
  const g = S.g; if (!g || !cv || !cv.isConnected || S.paused || S.guide) return;
  if (e.type === "keydown") { const n = "1234".indexOf(e.key); if (n >= 0 && g.poss === "us" && g.mode === "live" && !view.cutting) E.throwTo(g, IDX[ORDER[n]]); }
  // Space bar: the Boost button on a computer. Holding it down does not count; tap it.
  if (e.key === " " && e.target === document.body) { e.preventDefault(); if (e.type === "keydown" && !e.repeat) onHustle(); }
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
  else if (t.id === "auto") setAuto(!S.auto);
  else if (t.id === "snap") {
    if (g.poss === "us") E.snap(g);
    else if (!S.hike) { S.hike = performance.now() + 900; t.disabled = true; t.textContent = "Set…"; }
  } else if (t.id === "next") { Snd.sfx("tap"); E.next(g); view.clear(); fresh = true; if (g.mode === "over") finish(); }
}
// What the field says when you pick a team plan.
const PLAN_SAYS = { o: { safe: "SAFE: SHORT PASSES", balanced: "BALANCED: A MIX", bold: "BOLD: GO DEEP!" }, d: { safe: "SAFE: STAY BACK", balanced: "BALANCED: MIX IT UP", bold: "BOLD: UP CLOSE!" } };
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
    <button type="button" class="btn solid big" data-close>Back to the ${S.guide ? "practice" : "game"}</button>
    ${S.guide ? "" : '<button type="button" class="btn" id="m-show">Show me how (leaves this game)</button>'}
    <a class="btn" href="${QUIT_HREF}" id="quit">Quit this ${S.guide ? "practice" : "game"}</a></div>`;
  $("sheet").hidden = false;
  const flipSw = (id, now) => { const b = $(id); b.setAttribute("aria-checked", now); b.querySelector("i").textContent = now ? "On" : "Off"; };
  $("m-sound").onclick = () => { Snd.setSound(!Snd.soundOn()); flipSw("m-sound", Snd.soundOn()); Snd.sfx("pick"); };
  $("m-auto").onclick = () => { setAuto(!S.auto); flipSw("m-auto", S.auto); };
  $("m-tips").onclick = () => { S.tips = !S.tips; store("rams-drive-tips", S.tips ? "on" : "off"); flipSw("m-tips", S.tips); S.key = ""; };
  if ($("m-show")) $("m-show").onclick = (e) => { e.stopPropagation(); cancelAnimationFrame(raf); guideStart(); };
}

// ---- "Show me how": a practice where Coach tells you each tap, and the game waits for you ----
// A real game, played for you to learn on: the Visitors' defense is set by hand, they have no special
// moves, Auto QB is off so that you throw, and nothing is saved. Each step says what Coach says, what to
// point at, which taps count (everything else is ignored), and when the step is done. A step with `hold`
// stops the play until you have done it.
const pn = (g, role) => `<b>${esc(g.lineup[IDX[role]].first)}</b>`;
const caught = (g) => g.result && (g.result.kind === "down" || g.result.kind === "td");
// A practice play that went wrong is run again, but not for ever: after three goes Coach moves on.
const redo = (g) => !caught(g) && S.guide.tries < 3;
const GUIDE = [
  // Play 1: pick a route, snap, throw, run.
  { seg: 0, say: (g) => `You are the quarterback, in the gold ring. The four buttons below are your receivers. Tap ${pn(g, "X")} to pick her route.`, point: '[data-role="X"]', allow: ["role:X"], done: () => S.sheetRole === "X" && !$("sheet").hidden },
  { say: () => "Look at her defender: she is <b>up close, on her outside</b>. So cut inside, away from her. Tap <b>In</b>.", point: '[data-route="in"]', allow: ["route:in"], done: (g) => g.routes.X === "in" && $("sheet").hidden },
  { say: () => "Good. Now tap <b>Snap the ball</b> to start the play.", point: "#snap", allow: ["snap"], done: (g) => g.mode === "live" },
  { say: (g) => `Watch ${pn(g, "X")} run 7 yards and cut across the middle…`, done: (g) => g.play.t >= 1.5 || g.play.phase !== "pocket" },
  { hold: true, say: (g) => `She got away from her defender! Her button is a throw button now. Tap ${pn(g, "X")} to throw to her.`, point: '[data-throw="2"]', allow: ["throw:2"], done: (g) => g.play.phase !== "pocket" },
  { say: () => "Nice throw!", done: (g) => g.play.phase === "run" },
  { hold: true, press: true, say: () => "Caught! Now <b>press and hold on the field</b> in front of her. She runs to your finger.", spot: (g) => ({ x: g.play.carrier.x + 5, y: g.play.carrier.y + 9 }), allow: ["field"], done: () => S.guide.pressed },
  { say: () => "Keep holding, and slide your finger to steer away from the defenders.", allow: ["field"], done: () => false },
  { result: true, again: redo, button: (g) => (redo(g) ? "Try again" : "Next"),
    say: (g) => (caught(g) ? `A defender pulled her flag, so the play stops there: <b>${g.result.yards} yards</b>. That is a whole play!` : redo(g) ? "That one got away. It happens to every quarterback. Let's try it again." : "That one got away too. It happens. Let's go on to the next thing."), point: "#next", allow: ["next"] },
  // Play 2: the team plan, and a target for the quarterback.
  { seg: 1, say: () => "You can also set the whole team with one tap. That is the <b>team plan</b>. Tap <b>Bold</b>: everybody runs deep.", point: '[data-style="bold"]', allow: ["style:bold"], done: (g) => g.style.o === "bold" },
  { say: (g) => `See the routes change? Now choose who gets the ball. Tap ${pn(g, "Z")}.`, point: '[data-role="Z"]', allow: ["role:Z"], done: () => S.sheetRole === "Z" && !$("sheet").hidden },
  { say: () => "Tap <b>Throw to her</b>. Then your quarterback throws to her by herself.", point: "[data-target]", allow: ["target"], done: (g) => g.target === "Z" && $("sheet").hidden },
  { say: (g) => `The star means ${pn(g, "Z")} is your target. Tap <b>Snap the ball</b> and watch.`, point: "#snap", allow: ["snap"], done: (g) => g.mode === "live" },
  { say: (g) => `No tap needed this time. Your quarterback waits for ${pn(g, "Z")} to make her cut…`, done: (g) => g.play.phase !== "pocket" },
  { say: () => "…and throws!", done: (g) => g.play.phase === "run" },
  { hold: true, press: true, say: () => "Caught! <b>Press and hold</b> up the field and run.", spot: (g) => ({ x: g.play.carrier.x, y: g.play.carrier.y + 9 }), allow: ["field"], done: () => S.guide.pressed },
  { say: () => "Go!", allow: ["field"], done: () => false },
  { result: true, again: redo, button: (g) => (redo(g) ? "Try again" : "Next"),
    say: (g) => (caught(g) ? "A plan and a target: two taps, and the play runs itself. You can still tap a name to throw somewhere else." : redo(g) ? "Not that time. Let's try it again." : "Not that time either. Let's go on to the next thing."), point: "#next", allow: ["next"] },
  // Play 3: special moves on offense.
  { seg: 2, say: () => "Now the fun part: <b>special moves</b>. They are superpowers, and each works once a game. Here are two of them. Tap <b>Fire Pass</b> to light it.", point: '[data-sp="fire"]', allow: ["sp:fire"], done: (g) => g.play.armed.fire },
  { say: () => "It's lit. Nobody can intercept a Fire Pass or knock it down. Tap <b>Snap the ball</b>.", point: "#snap", allow: ["snap"], done: (g) => g.mode === "live" },
  { say: (g) => `${pn(g, "Z")} is running a Go route, straight up the field…`, done: (g) => g.play.t >= 1.3 || g.play.phase !== "pocket" },
  { hold: true, say: (g) => `Let it fly! Tap ${pn(g, "Z")}.`, point: '[data-throw="4"]', allow: ["throw:4"], done: (g) => g.play.phase !== "pocket" },
  { say: () => "Fire Pass!", done: (g) => g.play.phase === "run" && !view.cutting && !S.cuts.length && !S.cut },
  { hold: true, say: () => "She's got it, and the blast knocked her defender down. Now tap <b>Turbo</b>: 3 seconds of super speed, and nobody can pull her flag.", point: '[data-sp="turbo"]', allow: ["sp:turbo"], done: (g) => g.specials.us.turbo < 1 },
  { hold: true, press: true, say: () => "<b>Press and hold</b> up the field and run for the end zone!", spot: (g) => ({ x: g.play.carrier.x, y: g.play.carrier.y + 10 }), allow: ["field"], done: () => S.guide.pressed && !view.cutting },
  { say: () => "Go, go, go!", allow: ["field"], done: () => false },
  { result: true, again: redo, button: (g) => (redo(g) ? "Try again" : "Play defense"),
    say: (g) => (redo(g) ? "Let's run that one again." : !caught(g) ? "Now let's learn defense." : g.result.kind === "td" ? "<b>Touchdown!</b> That is 6 points. Now let's learn defense." : `<b>${g.result.yards} yards!</b> Now let's learn defense.`), point: "#next", allow: ["next"] },
  // Play 4: defense, and the Boost button.
  { seg: 3, say: () => "The Visitors have the ball now, and you see the field from the other side. You are the <b>Safety</b>, in the gold ring. Tap <b>Ready</b>.", point: "#snap", allow: ["snap"], done: (g) => g.mode === "live" },
  { hold: true, press: true, say: () => "<b>Press and hold on the field</b> and your defender runs to your finger. Try it now.", spot: (g) => { const me = g.play.def.find((d) => d.human); return { x: me.x + (me.x < 15 ? 4 : -4), y: me.y - 4 }; }, allow: ["field"], done: () => S.guide.pressed },
  { say: () => "That's it. Stay behind the receivers and watch the ball. When she throws, run to it.", allow: ["field"], done: (g) => g.play.phase === "run" },
  { boost: true, hold: true, say: () => "She caught it! See the round <b>Boost</b> button? <b>Tap it fast, again and again</b>, until the bar on the left is full.", point: "#hustle", allow: ["hustle"], done: (g) => g.boost.left > 0 },
  { hold: true, say: () => "<b>Team boost!</b> Your whole team is faster for a few seconds, and every tap gives your own player a burst. Now tap <b>Flag Dash</b> to rocket after her.", point: '[data-sp="dash"]', allow: ["sp:dash"], done: (g) => g.specials.us.dash < 1 },
  { hold: true, press: true, say: () => "Now <b>press and hold on the girl with the ball</b>, and keep your finger on her, to pull her flag!", spot: (g) => g.play.carrier, allow: ["field"], done: () => S.guide.pressed && !view.cutting },
  { say: () => "Get her!", allow: ["field"], done: () => false },
  { result: true, again: (g) => !g.play.carrier && S.guide.tries < 2, button: (g) => (!g.play.carrier && S.guide.tries < 2 ? "One more" : "Finish practice"),
    say: (g) => (!g.play.carrier && S.guide.tries < 2 ? "Your teammates stopped that one before it got to you. Let's see one more, so you can try Boost and Flag Dash."
      : `${g.result.byYou ? "<b>You stopped her!</b> " : ""}That is the whole game: pick a plan and routes, throw, run, chase, tap Boost, and use a special move when its button glows.`), point: "#next", allow: ["next"] },
];
const SEG_NAMES = ["Offense", "Team plan", "Special moves", "Defense"];
const GUIDE_BOOST = GUIDE.findIndex((s) => s.boost); // from here on the Boost button and its bar are on show
const gstep = () => (S.guide ? GUIDE[S.guide.i] : null);
// Is this tap the one Coach asked for? Outside the practice, every tap counts.
function may(action) {
  const st = gstep(); if (!st) return true;
  if ((st.allow || []).includes(action)) { if (action === "field") S.guide.pressed = true; return true; }
  const el = $("coach"); if (el) { el.classList.remove("no"); void el.offsetWidth; el.classList.add("no"); }
  return false;
}
function guideStart() {
  S.guide = { i: 0, seg: 0, pressed: false, tries: 0, el: null, acc: 0 };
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
  g.boost.bar = n === 3 ? 0.6 : 0; g.boost.left = g.boost.pep = 0; // a few taps fill it in the practice
  if (n === 0) { E.setDefense(g, { deep: false, rush: true, rushX: 18, looks: [{ press: true, shade: 1 }, press, press] }); E.setRoute(g, "X", "slant"); }
  if (n === 1) E.setDefense(g, { deep: false, rush: true, rushX: 18, looks: [press, press, press] });
  if (n === 2) { E.setDefense(g, { deep: false, rush: true, rushX: 18, looks: [press, press, press] }); E.setRoute(g, "Z", "go"); g.specials.us.fire = g.specials.us.turbo = 1; }
  if (n === 3) { E.setRole(g, "safety"); g.specials.us.dash = 1; }
  view.clear(); fresh = true; S.cuts.length = 0; S.cut = null; S.hike = 0; S.sheetRole = ""; $("sheet").hidden = true;
  guideGo(GUIDE.findIndex((s) => s.seg === n));
}
function guideGo(i) {
  const G = S.guide; G.i = i; G.pressed = false; S.key = "";
  const st = GUIDE[i], el = $("coach");
  el.hidden = false; el.classList.remove("no");
  el.querySelector("p").innerHTML = st.say(S.g);
  el.querySelector("small").innerHTML = SEG_NAMES.map((n, k) => `<i${k === G.seg ? ' class="on"' : ""}>${n}</i>`).join("");
}
// Move on when a step is done. A play that ends early skips to its result card.
function guideCheck(g) {
  for (let n = 0; n < GUIDE.length; n++) {
    const st = gstep();
    if (st.result) return;
    if (g.mode === "dead" || (st.done && st.done(g))) guideGo(S.guide.i + 1); else return;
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
// Show what to tap: a bouncing arrow over a button, or a ring on the grass to put your finger on.
function guidePoint(g) {
  const G = S.guide, st = gstep(), box = S.root.firstElementChild.getBoundingClientRect(), arrow = $("g-arrow"), ring = $("g-spot");
  $("coach").hidden = S.paused;
  const el = st.point && !S.paused && !view.cutting ? S.root.querySelector(st.point) : null;
  if (el !== G.el) { if (G.el) G.el.classList.remove("g-on"); if (el) el.classList.add("g-on"); G.el = el; }
  arrow.hidden = !el;
  if (el) { const r = el.getBoundingClientRect(); arrow.style.left = r.left + r.width / 2 - box.left + "px"; arrow.style.top = r.top - box.top + "px"; }
  const at = st.spot && !S.paused && !view.cutting && !(st.press && G.pressed) && g.mode === "live" ? st.spot(g) : null;
  ring.hidden = !at;
  if (at) {
    // Keep the ring on the part of the field you can touch: under Coach's words, above the move buttons.
    const p = view.screen(at), f = cv.getBoundingClientRect(), co = $("coach").getBoundingClientRect(), sp = $("specials").getBoundingClientRect();
    const top = Math.max(f.top, co.bottom) + 48, low = Math.max(top, (sp.height ? Math.min(f.bottom, sp.top) : f.bottom) - 48);
    let x = Math.max(f.left + 48, Math.min(f.right - 48, p.x));
    const y = Math.max(top, Math.min(low, p.y)), hu = $("hustle").hidden ? null : $("hustle").getBoundingClientRect();
    // Not on top of the Boost button either: a finger there would tap the button, not the field.
    if (hu && x > hu.left - 50 && y > hu.top - 50 && y < hu.bottom + 50) x = hu.left - 50;
    ring.style.left = x - box.left + "px";
    ring.style.top = y - box.top + "px";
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
    <p class="quiet">Your quarterback is also the defender you run when the Visitors have the ball. Speed helps everywhere, Arm at quarterback, Hands for receivers, and Defense when the Visitors have the ball.</p>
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
function chips(throwing, off) {
  const g = S.g;
  return `<div class="recv4${throwing ? " throw" : ""}">${ORDER.map((role, n) => {
    const who = g.lineup[IDX[role]], star = g.target === role;
    return `<button type="button" ${throwing ? `data-throw="${IDX[role]}"` : `data-role="${role}"`} style="--c:${COLOR[role]}"${star ? ' class="tgt"' : ""}${off ? " disabled" : ""}><i>${esc(who.tag || String(n + 1))}</i><b>${star ? "&#9733; " : ""}${esc(who.first)}</b><span>${routeName(role)}</span></button>`;
  }).join("")}</div>`;
}
function renderPanel() {
  const g = S.g, P = g.play, us = g.poss === "us", el = $("panel");
  $("s-us").textContent = g.score.us; $("s-them").textContent = g.score.them;
  $("side").textContent = us ? "Offense" : "Defense"; $("side").className = "side " + (us ? "o" : "d");
  $("down").textContent = E.downText(g);
  $("drive").textContent = S.guide ? "Practice" : `Drive ${E.driveNumber(g)}/${E.RULES.DRIVES}`;
  const auto = S.auto && !S.guide, st = gstep();
  // Between plays: bring someone in off the bench, or swap two spots. Not in the practice.
  const subs = S.guide || !E.bench(g).length && g.lineup.some((p) => !p.id) ? "" : '<button type="button" class="subs" id="subs">Subs</button>';
  $("clock").hidden = !(g.mode === "live" && P.phase === "pocket");
  $("hustle").hidden = !hustleOn(g);
  $("boostbar").hidden = !!S.guide && S.guide.i < GUIDE_BOOST;
  // The team plan: one tap for the whole team. In the practice it is on show for the play that teaches it.
  const side = us ? "o" : "d", plans = !S.guide || S.guide.seg === 1;
  const top = (words) => `<div class="hintrow">${plans ? `<div class="plan" role="group" aria-label="Team plan"><span>Plan</span>${E.STYLE_IDS.map((id) => `<button type="button" data-style="${id}" aria-pressed="${g.style[side] === id}" title="${esc(E.STYLES[id][side])}">${E.STYLES[id].name}</button>`).join("")}</div>` : `<p class="hint">${words}</p>`}${subs}</div>`;
  const star = us && g.target ? g.lineup[IDX[g.target]].first : "";
  let h = "";
  S.hint = "";
  if (g.mode === "call" && us) {
    h = `${top("Tap a name to pick her route. Then snap.")}${chips(false)}
      <div class="snaprow${S.guide ? " solo" : ""}">${S.guide ? "" : `<button type="button" class="autoqb" id="auto" role="switch" aria-checked="${S.auto}"><b>Auto QB</b><i>${S.auto ? "On" : "Off"}</i></button>`}<button type="button" class="btn solid big" id="snap">Snap the ball</button></div>`;
    S.hint = "TAP A PLAYER TO PICK HER ROUTE";
  } else if (g.mode === "call") {
    const job = (k, name, what) => `<button type="button" data-job="${k}" aria-pressed="${g.role === k}"><b>${name}</b><small>${what}</small></button>`;
    h = `${top("Visitors' ball. Pick your job on defense.")}
      <div class="seg">${job("safety", "Safety", "Start deep. Run to the ball when it is thrown.")}${job("rush", "Rusher", "Start 7 yards back. Chase the quarterback.")}</div>
      <button type="button" class="btn solid big" id="snap">Ready</button>`;
    S.hint = "PICK YOUR JOB AND YOUR PLAN. THEN TAP READY";
  } else if (g.mode === "live" && us) {
    if (P.phase === "run") { h = `<p class="hint big">Press and hold where she should run.<br>Tap <b>Boost</b> again and again to run faster.</p>`; S.hint = "PRESS AND HOLD WHERE SHE SHOULD RUN"; }
    else {
      h = `<p class="hint">${P.phase === "air" ? "The ball is in the air…" : star ? `She throws to <b>&#9733; ${esc(star)}</b> after her cut, if she is open. Or tap a name now.` : auto ? "Auto QB throws when someone gets open. Or tap a name now." : "Tap a name to throw to her. Drag behind the line to move."}</p>${chips(true, P.phase !== "pocket")}`;
      if (P.phase === "pocket") S.hint = star ? `WAITING FOR ${star.slice(0, 10).toUpperCase()} TO MAKE HER CUT` : auto ? "AUTO QB IS LOOKING FOR AN OPEN RECEIVER" : "TAP A NAME BELOW TO THROW";
    }
  } else if (g.mode === "live") {
    h = `<p class="hint big">Press and hold on the field and you run there. Tap <b>Boost</b> to run faster.<br>${P.phase === "run" ? "Get to the girl with the ball and pull her flag." : g.role === "rush" ? "Get to the quarterback before she throws." : "Watch the quarterback. Run to the ball when she throws."}</p>`;
    S.hint = P.phase === "run" ? "GET TO HER AND PULL THE FLAG" : "PRESS AND HOLD WHERE YOU WANT TO RUN";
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
  renderMoves(g);
  // On a short phone a tall panel reaches up over the bottom of the field: keep the move buttons clear of it.
  const lift = 6 + Math.max(0, el.offsetHeight - el.parentNode.clientHeight);
  $("specials").style.bottom = lift + "px";
  // The Boost button and the team's bar sit just above the move buttons.
  $("hustle").style.bottom = $("boostbar").style.bottom = ($("specials").offsetHeight ? $("specials").offsetHeight + lift : lift) + 10 + "px";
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
  // Special moves that were just used wait in line for their comic panel (see frame()).
  // The team boost does not stop the play: the bar flashes, the field shouts it, and everyone lights up.
  while (g.events.length) {
    const ev = g.events.shift();
    if (ev.id === "boost") { Snd.sfx("boost"); view.callOut("TEAM BOOST!", "#8dff6a", 1.6); view.shake(0.3, 3); for (const p of us ? P.off : P.def) view.burst("pep", p); continue; }
    S.cuts.push(ev); S.key = "";
  }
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
    if (ev && (g.mode === "live" || g.mode === "call")) startCut(g, ev); else S.cuts.length = 0;
  }
  const P = g.play, key = [g.mode, g.poss, P.phase, g.idx, g.drive.down, g.drive.phase, g.role, P.armed.fire, S.auto, S.tips, g.style.o, g.style.d, g.target, P.pick, S.guide ? S.guide.i : -1, g.lineup.map((p) => p.id).join(), ...E.SPECIAL_IDS.map((id) => +E.canUse(g, id))].join("|");
  if (key !== S.key) { S.key = key; renderPanel(); }
  // The team's boost bar: how full it is, and lit up while the boost is on.
  const bar = Math.round(g.boost.bar * 100) + (g.boost.left > 0 ? "on" : "");
  if (bar !== S.bar) { S.bar = bar; $("boost-fill").style.height = g.boost.bar * 100 + "%"; $("boostbar").classList.toggle("on", g.boost.left > 0); $("hustle").classList.toggle("on", g.boost.left > 0); }
  if (g.mode === "live" && P.phase === "pocket") $("clock-bar").style.width = Math.max(0, 100 * (1 - P.t / E.RULES.CLOCK)) + "%";
  const held = !!S.guide && !!gstep().hold;
  if (S.guide) guidePoint(g);
  view.draw(S, now / 1000, S.paused || view.cutting || held ? 0 : dt, fresh);
  fresh = false;
}

// ---- Final whistle ----
async function finish() {
  const g = S.g, r = E.summary(g);
  cancelAnimationFrame(raf); S.g = null; S.looks = null;
  deal(); // new abilities for the next game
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
      <button type="button" class="btn" id="home">Change players or look</button></section>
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
