// Rams Drive: the page side of the game. Draws the field, takes taps, shows the results and the leaderboard.
// The rules and the play itself are in engine.js. This file is only sent to signed-in team members,
// and the names it shows come from the roster on the server (/api/players), never from the code.
import * as E from "./engine.js";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const $ = (id) => document.getElementById(id);
const api = async (path, opt = {}) => {
  const r = await fetch(path, { credentials: "same-origin", ...opt });
  if (!r.ok) throw new Error((await r.text().catch(() => "")) || "Error " + r.status);
  return r.json();
};

// Receivers left to right as they line up, each with her own colour on the field and on her button.
const ORDER = ["X", "Y", "C", "Z"];
const IDX = { C: 1, X: 2, Y: 3, Z: 4 };
const COLOR = { X: "#4cc9ff", Y: "#ff9d42", C: "#f4f6fb", Z: "#ff78b9" };
const GOLD = "#f2c81e";

const S = { root: null, me: null, roster: [], board: null, g: null, qbId: "", tips: true, cam: 0, key: "", flash: null, hike: 0, down: false, seen: {} };
try { S.tips = localStorage.getItem("rams-drive-tips") !== "off"; } catch {}

export async function start(root, me) {
  S.root = root; S.me = me;
  root.innerHTML = '<div class="gate"><p>Loading the roster…</p></div>';
  try {
    const d = await api("/api/players");
    S.roster = d.roster.map((r) => ({ id: r.id, first: r.first, last: r.last, n: (d.players[r.id] || {}).n ?? null, you: !!r.you }));
  } catch { S.roster = []; }
  try { S.board = await api("/api/game"); } catch { S.board = null; }
  const you = S.roster.find((p) => p.you);
  let saved = ""; try { saved = localStorage.getItem("rams-drive-qb") || ""; } catch {}
  S.qbId = (you || S.roster.find((p) => p.id === saved) || S.roster[0] || {}).id || "";
  home();
}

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
function home() {
  S.g = null;
  const opts = S.roster.map((p) => `<option value="${esc(p.id)}"${p.id === S.qbId ? " selected" : ""}>${esc(p.first + (p.last ? " " + p.last : ""))}</option>`).join("");
  S.root.innerHTML = `<div class="home">
    <header class="top"><a class="exit" href="/">&larr; Team site</a></header>
    <div class="title"><img src="/rams.webp" alt=""><div><h1>Rams Drive</h1><p>Flag football the way our league plays it. Call the routes, read the defense, pull the flag.</p></div></div>
    <section class="card">
      ${opts ? `<label for="qb">Who are you playing as?</label><select id="qb">${opts}</select>` : ""}
      <button type="button" class="btn solid big" id="go">Play a game</button>
      ${S.board && S.board.canSave === false ? '<p class="quiet">Guests can play, but their results are not saved on the leaderboard.</p>' : ""}
    </section>
    <section class="card"><h2>How it works</h2><ol class="how">
      <li>A game is <b>3 drives for each team</b>. On offense you are the quarterback. On defense you are one defender.</li>
      <li>Every drive starts on the offense's own 5-yard line. <b>4 downs to cross midfield, then 3 plays to score.</b></li>
      <li>Before the snap, look at each receiver's defender. <b>Backed off? Throw short. Up close? Run past her,</b> or cut away from the side she is standing on.</li>
      <li>The rusher starts <b>7 yards back</b>, and the quarterback has <b>7 seconds</b> to throw.</li>
      <li>On defense, press and hold on the field and you run there. Reach the girl with the ball to pull her flag.</li>
      <li>Touchdown 6 points. Extra point: 1 from the 5-yard line or 2 from the 10.</li>
      <li><b>Special moves</b> are the video-game part: three on offense, three on defense, each <b>once a game</b>. The Visitors have them too.</li></ol>
      <div class="moves">${E.SPECIAL_IDS.map((id) => `<p><b>${E.SPECIALS[id].name}</b> <i>${E.SPECIALS[id].side === "o" ? "offense" : "defense"}</i><br>${E.SPECIALS[id].what}</p>`).join("")}</div></section>
    <section class="card"><h2>Leaderboard</h2>${boardHtml(S.board)}</section>
  </div>`;
  const qb = $("qb");
  if (qb) qb.onchange = () => { S.qbId = qb.value; try { localStorage.setItem("rams-drive-qb", S.qbId); } catch {} };
  $("go").onclick = play;
}

// ---- Game screen ----
const PX = 6, MARGIN = 6, LW = E.FIELD.W * PX + MARGIN * 2;
let LH = 200, K = 2, cv, c, buf, b, dither, last = 0, raf = 0;

function play() {
  S.g = E.createGame({ seed: (Date.now() ^ (Math.random() * 2 ** 31)) >>> 0, roster: S.roster, qbId: S.qbId });
  S.root.innerHTML = `<div class="game">
    <header class="hud"><a class="exit" href="/play" id="quit">Quit</a>
      <div class="score"><b>RAMS</b><span id="s-us">0</span><i>:</i><span id="s-them">0</span><b>VISITORS</b></div>
      <button type="button" class="ghost" id="tips" aria-pressed="${S.tips}">Tips ${S.tips ? "on" : "off"}</button></header>
    <div class="downbar"><span class="side" id="side"></span><span id="down"></span><span id="drive"></span></div>
    <div class="fieldwrap" id="wrap"><canvas id="field" aria-label="The field"></canvas>
      <div class="clock" id="clock" hidden><i id="clock-bar"></i><span>7 seconds to throw</span></div>
      <div class="specials" id="specials"></div>
      <div class="flash" id="flash" hidden></div></div>
    <div class="panelwrap"><div class="panel" id="panel"></div></div>
    <div class="sheet" id="sheet" hidden></div>
  </div>`;
  cv = $("field"); c = cv.getContext("2d");
  buf = document.createElement("canvas"); b = buf.getContext("2d");
  const d = document.createElement("canvas"); d.width = d.height = 2;
  const dc = d.getContext("2d"); dc.fillStyle = "rgba(0,0,0,.2)"; dc.fillRect(0, 0, 1, 1); dc.fillRect(1, 1, 1, 1);
  dither = b.createPattern(d, "repeat");
  $("tips").onclick = () => { S.tips = !S.tips; try { localStorage.setItem("rams-drive-tips", S.tips ? "on" : "off"); } catch {}
    $("tips").textContent = "Tips " + (S.tips ? "on" : "off"); $("tips").setAttribute("aria-pressed", S.tips); };
  cv.addEventListener("pointerdown", onDown); cv.addEventListener("pointermove", onMove);
  for (const ev of ["pointerup", "pointercancel", "pointerleave"]) cv.addEventListener(ev, onUp);
  $("panel").addEventListener("click", onPanel);
  $("sheet").addEventListener("click", onSheet);
  $("specials").addEventListener("click", (e) => { const t = e.target.closest("button"); if (t && S.g && E.useSpecial(S.g, t.dataset.sp)) S.key = ""; });
  addEventListener("resize", resize);
  addEventListener("keydown", onKey);
  resize();
  S.cam = camTarget(); S.key = ""; S.flash = null; S.hike = 0;
  last = performance.now();
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(frame);
}

function resize() {
  if (!cv || !cv.isConnected) return;
  const wrap = $("wrap"), w = wrap.clientWidth, h = wrap.clientHeight;
  // As wide as fits, but never so wide that fewer than about 26 yards of field show.
  const cssW = Math.max(160, Math.min(w, 560, h * 1.2)), unit = cssW / LW;
  LH = Math.max(120, Math.floor(h / unit));
  K = Math.max(2, Math.min(8, Math.round(unit * (window.devicePixelRatio || 1))));
  cv.width = LW * K; cv.height = LH * K;
  cv.style.width = cssW + "px"; cv.style.height = LH * unit + "px";
  buf.width = LW; buf.height = LH;
}

// ---- Camera: your team is always at the bottom, looking up the field. ----
const flip = () => S.g.poss === "them";
const vis = () => LH / PX;
function camTarget() {
  const g = S.g, P = g.play;
  // On offense, leave room under the quarterback for the special move buttons.
  let cam = P.los - (flip() ? 9 : 12);
  const f = P.phase === "air" ? P.ball : P.phase === "run" || (P.phase === "done" && P.carrier) ? P.carrier : null;
  if (f) {
    const lo = flip() ? 9 : 9, hi = vis() - (flip() ? 9 : 9);
    if (f.y > cam + hi) cam = f.y - hi;
    if (f.y < cam + lo) cam = f.y - lo;
  }
  return Math.max(-2, Math.min(E.FIELD.L + 2 - vis(), cam));
}
const X = (x) => MARGIN + (flip() ? E.FIELD.W - x : x) * PX;
const Y = (y) => (flip() ? (y - S.cam) * PX : LH - (y - S.cam) * PX);
function toWorld(e) {
  const r = cv.getBoundingClientRect(), lx = ((e.clientX - r.left) / r.width) * LW, ly = ((e.clientY - r.top) / r.height) * LH;
  const x = (lx - MARGIN) / PX, y = flip() ? S.cam + ly / PX : S.cam + (LH - ly) / PX;
  return { x: flip() ? E.FIELD.W - x : x, y };
}

// ---- Input ----
function nearestReceiver(p, reach) {
  let best = null, d = reach;
  for (const o of S.g.play.off.slice(1)) { const dd = Math.hypot(o.x - p.x, o.y - p.y); if (dd < d) { d = dd; best = o; } }
  return best;
}
function onDown(e) {
  const g = S.g; if (!g) return;
  e.preventDefault();
  S.down = true;
  try { cv.setPointerCapture(e.pointerId); } catch {}
  const p = toWorld(e), P = g.play;
  if (g.poss === "us") {
    if (g.mode === "call") { const o = nearestReceiver(p, 3.2); if (o) openSheet(o.role); }
    else if (g.mode === "live" && P.phase === "pocket") { const o = nearestReceiver(p, 5); if (o) E.throwTo(g, o.i); }
    else if (g.mode === "live" && P.phase === "run") g.input.steer = p;
  } else if (g.mode === "live") g.input.move = p;
}
function onMove(e) {
  const g = S.g; if (!g || !S.down || g.mode !== "live") return;
  const p = toWorld(e);
  if (g.poss === "us") { if (g.play.phase === "run") g.input.steer = p; }
  else g.input.move = p;
}
function onUp() {
  S.down = false;
  if (S.g) S.g.input.steer = null; // let go and she runs straight; your defender keeps going to the last spot
}
function onKey(e) {
  const g = S.g; if (!g || !cv || !cv.isConnected) return;
  const n = "1234".indexOf(e.key);
  if (n >= 0 && g.poss === "us" && g.mode === "live") E.throwTo(g, IDX[ORDER[n]]);
}
function onPanel(e) {
  const g = S.g, t = e.target.closest("button"); if (!t || !g) return;
  if (t.dataset.role) openSheet(t.dataset.role);
  else if (t.dataset.throw) E.throwTo(g, +t.dataset.throw);
  else if (t.dataset.job) { E.setRole(g, t.dataset.job); S.key = ""; }
  else if (t.dataset.xp) E.chooseXp(g, +t.dataset.xp);
  else if (t.id === "snap") {
    if (g.poss === "us") E.snap(g);
    else if (!S.hike) { S.hike = performance.now() + 900; t.disabled = true; t.textContent = "Set…"; }
  } else if (t.id === "next") { E.next(g); S.flash = null; $("flash").hidden = true; if (g.mode === "over") finish(); }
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
  const t = e.target.closest("button");
  if (t && t.dataset.route) { E.setRoute(S.g, t.dataset.for, t.dataset.route); S.key = ""; }
  if (t || e.target === $("sheet")) $("sheet").hidden = true;
}

// ---- Panel under the field: changes with what is happening ----
const routeName = (role) => E.ROUTES[S.g.routes[role]].name;
function chips(throwing, off) {
  const g = S.g;
  return `<div class="recv4">${ORDER.map((role, n) => {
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
  if (g.mode === "call" && us) {
    h = `<p class="hint">Tap a receiver to pick her route.</p>${chips(false)}<button type="button" class="btn solid big" id="snap">Snap the ball</button>`;
  } else if (g.mode === "call") {
    const job = (k, name, what) => `<button type="button" data-job="${k}" aria-pressed="${g.role === k}"><b>${name}</b><small>${what}</small></button>`;
    h = `<p class="hint">Visitors' ball. Pick your job on defense.</p>
      <div class="seg">${job("safety", "Safety", "Start deep. Run to the ball when it is thrown.")}${job("rush", "Rusher", "Start 7 yards back. Chase the quarterback.")}</div>
      <button type="button" class="btn solid big" id="snap">Ready</button>`;
  } else if (g.mode === "live" && us) {
    if (P.phase === "run") h = `<p class="hint big">Press and hold where she should run.<br>Cut away from the defenders.</p>`;
    else h = `<p class="hint">${P.phase === "air" ? "The ball is in the air…" : "Tap the open receiver to throw to her."}</p>${chips(true, P.phase !== "pocket")}`;
  } else if (g.mode === "live") {
    h = `<p class="hint big">Press and hold on the field and you run there.<br>${P.phase === "run" ? "Get to the girl with the ball and pull her flag." : g.role === "rush" ? "Get to the quarterback before she throws." : "Watch the quarterback. Run to the ball when she throws."}</p>`;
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
  // Special moves for the side you are playing: each once a game.
  const side = us ? "o" : "d", showMoves = g.mode === "call" || g.mode === "live";
  $("specials").innerHTML = !showMoves ? "" : E.SPECIAL_IDS.filter((id) => E.SPECIALS[id].side === side).map((id) => {
    const left = g.specials.us[id], on = id === "fire" && P.armed.fire;
    return `<button type="button" data-sp="${id}" class="${on ? "on" : ""}${left ? "" : " used"}" title="${esc(E.SPECIALS[id].what)}"${E.canUse(g, id) ? "" : " disabled"}><b>${E.SPECIALS[id].name}</b><span>${on ? "Ready" : left ? "1 left" : "Used"}</span></button>`;
  }).join("");
  if (g.mode !== "call") $("sheet").hidden = true;
}
const showFlash = (word, gold, ms = 1100) => { const f = $("flash"); f.textContent = word; f.hidden = false; f.className = "flash" + (gold ? " gold" : ""); S.flash = performance.now() + ms; };
const FLASH = { td: "TOUCHDOWN", int: "INTERCEPTED", incomplete: "INCOMPLETE", sack: "FLAG PULLED", clock: "7 SECONDS", down: "FLAG PULLED" };

// ---- Drawing ----
const SPRITE = {
  back: ["..hhhh..", ".hhhhhh.", ".hhhhhh.", "..shhs..", ".jjhhjj.", "sjjjjjjs", "sjjnnjjs", ".jjjjjj.", "fkkkkkkf", ".kk..kk."],
  front: ["..hhhh..", ".hhhhhh.", ".hssssh.", ".hssssh.", "..jssj..", "sjjjjjjs", "sjjnnjjs", ".jjjjjj.", "fkkkkkkf", ".kk..kk."],
  legs: [[".ss..ss.", ".bb..bb."], [".ss..bb.", ".bb....."], [".bb..ss.", ".....bb."]],
};
const PAL = {
  rams: { h: "#2a1c14", s: "#d9a57c", j: "#2f67cc", n: "#f2c81e", k: "#0f2a5c", f: "#f2c81e", b: "#10131a" },
  vis: { h: "#2a1c14", s: "#d9a57c", j: "#f4f6fb", n: "#aeb6c6", k: "#3a4152", f: "#ff5a4f", b: "#10131a" },
};
function sprite(px, py, team, facing, frame) {
  const rows = [...SPRITE[facing], ...SPRITE.legs[frame]], pal = PAL[team], x0 = Math.round(px) - 4, y0 = Math.round(py) - 11;
  b.fillStyle = "rgba(0,0,0,.28)"; b.fillRect(x0 + 1, y0 + 11, 6, 2);
  for (let r = 0; r < rows.length; r++) for (let q = 0; q < 8; q++) {
    const ch = rows[r][q]; if (ch === ".") continue;
    b.fillStyle = pal[ch]; b.fillRect(x0 + q, y0 + r, 1, 1);
  }
}
const moving = (p) => Math.hypot(p.vx, p.vy) > 0.6;
const legFrame = (p, t) => (moving(p) ? 1 + (Math.floor(t * 9) & 1) : 0);

function drawField() {
  const F = E.FIELD, g = S.g, P = g.play, x0 = MARGIN, w = F.W * PX;
  b.fillStyle = "#12381d"; b.fillRect(0, 0, LW, LH);
  const lo = Math.max(0, Math.floor(S.cam)), hi = Math.min(F.L, Math.ceil(S.cam + vis()) + 1);
  for (let y = lo; y < hi; y++) {
    const ez = y < F.OWN_GOAL || y >= F.GOAL, band = Math.floor((y + 100) / 5) & 1;
    b.fillStyle = ez ? (band ? "#1b4690" : "#1f4fa0") : band ? "#2f8742" : "#2a7b3b";
    const a = Y(y), z = Y(y + 1);
    b.fillRect(x0, Math.round(Math.min(a, z)), w, Math.ceil(Math.abs(a - z)));
  }
  // No-run zones: the 5 yards before midfield and before the goal line.
  b.fillStyle = dither;
  for (const top of [F.MID, F.GOAL]) { const a = Y(top - E.RULES.NO_RUN), z = Y(top); b.fillRect(x0, Math.round(Math.min(a, z)), w, Math.round(Math.abs(a - z))); }
  // Yard lines every 5, the goal lines, and midfield in gold.
  for (let y = 0; y <= F.L; y += 5) {
    const py = Math.round(Y(y)); if (py < -2 || py > LH + 2) continue;
    const goal = y === F.OWN_GOAL || y === F.GOAL, mid = y === F.MID;
    b.fillStyle = mid ? GOLD : goal || y === 0 || y === F.L ? "#ffffff" : "rgba(255,255,255,.5)";
    b.fillRect(x0, py - (goal || mid ? 1 : 0), w, goal || mid ? 2 : 1);
  }
  b.fillStyle = "rgba(255,255,255,.45)";
  for (let y = lo; y < hi; y++) { if (y % 5 === 0 || y < F.OWN_GOAL || y > F.GOAL) continue; const py = Math.round(Y(y)); b.fillRect(x0 + 1, py, 2, 1); b.fillRect(x0 + w - 3, py, 2, 1); }
  b.fillStyle = "#ffffff"; b.fillRect(x0 - 1, Math.round(Math.min(Y(0), Y(F.L))), 1, F.L * PX); b.fillRect(x0 + w, Math.round(Math.min(Y(0), Y(F.L))), 1, F.L * PX);
  // Line of scrimmage, and before the snap the rush line 7 yards from it.
  if (P.phase !== "done" || !P.carrier) { b.fillStyle = "#9cc2ff"; b.fillRect(x0, Math.round(Y(P.los)), w, 1); }
  if (g.mode === "call") { b.fillStyle = "rgba(255,255,255,.85)"; const py = Math.round(Y(P.los + E.RULES.RUSH)); for (let x = x0; x < x0 + w; x += 4) b.fillRect(x, py, 2, 1); }
}

function drawRoutes() {
  const g = S.g, P = g.play;
  if (g.poss !== "us" || !(g.mode === "call" || (g.mode === "live" && P.phase === "pocket"))) return;
  for (const o of P.off.slice(1)) {
    const pts = E.routePath(o.x0, o.y0, o.side, g.routes[o.role]);
    b.fillStyle = COLOR[o.role]; b.globalAlpha = g.mode === "call" ? 0.95 : 0.4;
    for (let d = 1.2; d < 30; d += 0.5) {
      const [x, y] = E.posOnPath(pts, d), end = E.posOnPath(pts, d + 0.5);
      if (end[0] === x && end[1] === y) { b.fillRect(Math.round(X(x)) - 2, Math.round(Y(y)) - 2, 4, 4); break; }
      if (Math.floor(d * 2) % 3 !== 2) b.fillRect(Math.round(X(x)) - 1, Math.round(Y(y)) - 1, 2, 2);
    }
    b.globalAlpha = 1;
  }
}

function drawPlayers(t) {
  const g = S.g, P = g.play, us = g.poss === "us", list = [];
  for (const o of P.off) list.push({ p: o, team: us ? "rams" : "vis", facing: us ? "back" : "front" });
  for (const d of P.def) list.push({ p: d, team: us ? "vis" : "rams", facing: us ? "front" : "back" });
  list.sort((a, z) => Y(a.p.y) - Y(z.p.y));
  for (const { p, team, facing } of list) {
    const px = X(p.x), py = Y(p.y);
    if (py < -6 || py > LH + 16) continue;
    // Gold ring: the player you control.
    if ((us && p.role === "QB") || p.human) { b.fillStyle = GOLD; b.fillRect(Math.round(px) - 5, Math.round(py), 10, 1); b.fillRect(Math.round(px) - 4, Math.round(py) + 1, 8, 1); b.fillRect(Math.round(px) - 4, Math.round(py) - 1, 8, 1); }
    const fx = P.fx, liveNow = g.mode === "live";
    // Turbo and Flag Dash: streaks trailing behind her.
    if (liveNow && ((p === P.carrier && P.tRun < fx.turbo) || (p === fx.dasher && P.t < fx.dash))) {
      const v = Math.hypot(p.vx, p.vy) || 1, ux = (p.vx / v) * (flip() ? -1 : 1), uy = (p.vy / v) * (flip() ? 1 : -1);
      for (let n = 1; n <= 4; n++) { b.fillStyle = p === P.carrier ? `rgba(242,200,30,${0.7 - n * 0.14})` : `rgba(160,215,255,${0.75 - n * 0.15})`; b.fillRect(Math.round(px - ux * n * 4) - 3, Math.round(py - uy * n * 4) - 8, 6, 7); }
    }
    sprite(px, py, team, facing, P.phase === "pre" || P.phase === "done" ? 0 : legFrame(p, t));
    // Freeze: receivers iced over.
    if (liveNow && p.route && P.t >= fx.freezeFrom && P.t < fx.freeze && P.phase !== "run") {
      b.fillStyle = "rgba(150,222,255,.6)"; b.fillRect(Math.round(px) - 5, Math.round(py) - 12, 10, 14);
      b.fillStyle = "#ffffff"; b.fillRect(Math.round(px) - 5, Math.round(py) - 12, 2, 1); b.fillRect(Math.round(px) + 3, Math.round(py) - 4, 2, 1); b.fillRect(Math.round(px) - 2, Math.round(py) + 1, 1, 1);
    }
    // Eagle Eye: a gold arrow over the receiver the ball is going to.
    if (liveNow && fx.read === p.i && p.route && P.phase !== "run") {
      const bob = Math.round(Math.sin(t * 9) * 1.5), ay = Math.round(py) - 17 + bob;
      b.fillStyle = GOLD; b.fillRect(Math.round(px) - 3, ay, 7, 2); b.fillRect(Math.round(px) - 2, ay + 2, 5, 1); b.fillRect(Math.round(px) - 1, ay + 3, 3, 1); b.fillRect(Math.round(px), ay + 4, 1, 1);
    }
    // Pump Fake: the defenders who bit on it.
    if (liveNow && P.t < fx.pump && !p.route && p.role !== "QB" && !p.human && (p.role !== "R" || !p.rush) && !P.carrier) { b.fillStyle = GOLD; b.fillRect(Math.round(px), Math.round(py) - 17, 2, 4); b.fillRect(Math.round(px), Math.round(py) - 12, 2, 1); }
    // Fire Pass switched on: the ball glows in her hand.
    if (p.role === "QB" && P.armed.fire && us && (P.phase === "pre" || P.phase === "pocket")) { b.fillStyle = (Math.floor(t * 10) & 1) ? "#ff9b2f" : "#ffd23f"; b.fillRect(Math.round(px) + 1, Math.round(py) - 8, 5, 1); b.fillRect(Math.round(px) + 2, Math.round(py) - 9, 3, 1); b.fillRect(Math.round(px) + 3, Math.round(py) - 10, 1, 1); }
    if (p === P.carrier || (p.role === "QB" && (P.phase === "pre" || P.phase === "pocket"))) { b.fillStyle = "#7a4a21"; b.fillRect(Math.round(px) + 2, Math.round(py) - 6, 3, 2); }
  }
  // The ball in the air: a shadow on the grass and the ball above it.
  if (P.phase === "air") {
    const k = P.ball.t / P.ball.T, h = Math.sin(Math.PI * k) * Math.min(4, P.ball.len / 5), px = Math.round(X(P.ball.x)), py = Math.round(Y(P.ball.y));
    b.fillStyle = "rgba(0,0,0,.3)"; b.fillRect(px - 1, py, 3, 1);
    if (P.ball.fire) {
      // A tail of flame behind the ball.
      const FIRE = ["#fff3a0", "#ffd23f", "#ff9b2f", "#ff5a1f", "#c9301a", "#7a1d10"];
      for (let n = FIRE.length; n >= 1; n--) {
        const kk = Math.max(0, k - n * 0.05), hh = Math.sin(Math.PI * kk) * Math.min(4, P.ball.len / 5);
        const fx2 = Math.round(X(P.ball.fx + (P.ball.to.x - P.ball.fx) * kk)), fy2 = Math.round(Y(P.ball.fy + (P.ball.to.y - P.ball.fy) * kk)) - 5 - Math.round(hh * PX);
        const sz = Math.max(2, 8 - n + ((Math.floor(t * 20) + n) & 1) * 2);
        b.fillStyle = FIRE[n - 1]; b.fillRect(fx2 - (sz >> 1), fy2 - (sz >> 1) + 1, sz, sz);
      }
    }
    b.fillStyle = P.ball.fire ? "#fff3a0" : "#8a5526"; b.fillRect(px - 1, py - 5 - Math.round(h * PX), 3, 2);
    b.fillStyle = "#f4f6fb"; b.fillRect(px, py - 5 - Math.round(h * PX), 1, 1);
  }
  // A pulled flag, held up.
  if (P.phase === "done" && P.puller) { b.fillStyle = PAL[us ? "rams" : "vis"].f; b.fillRect(Math.round(X(P.puller.x)) + 3, Math.round(Y(P.puller.y)) - 15, 2, 4); }
}

// Sharp text goes on top of the pixel picture.
function text(str, x, y, size, color, align = "center", weight = 600) {
  c.font = `${weight} ${size * K}px "Barlow Condensed", "Arial Narrow", sans-serif`;
  c.textAlign = align; c.textBaseline = "middle"; c.fillStyle = color;
  c.fillText(str, x * K, y * K);
}
function tag(str, x, y, color, ink = "#0b1730") {
  c.font = `800 ${7 * K}px "Barlow Condensed", "Arial Narrow", sans-serif`;
  const w = Math.max(9, c.measureText(str).width / K + 4);
  c.fillStyle = color; c.beginPath(); c.roundRect((x - w / 2) * K, (y - 4.5) * K, w * K, 9 * K, 3 * K); c.fill();
  text(str, x, y + 0.5, 7, ink, "center", 800);
}
function drawLabels() {
  const F = E.FIELD, g = S.g, P = g.play, us = g.poss === "us", left = MARGIN + 4, right = LW - MARGIN - 4;
  const on = (y) => { const py = Y(y); return py > 4 && py < LH - 4; };
  for (const [y, name] of [[5, "RAMS"], [65, "RAMS"]]) if (on(y)) text(name, LW / 2, Y(y), 22, "rgba(242,200,30,.85)", "center", 800);
  for (const y of [20, 30, 40, 50]) if (on(y)) { const n = String(Math.min(y - F.OWN_GOAL, F.GOAL - y)); text(n, left + 8, Y(y) , 9, "rgba(255,255,255,.55)", "center", 800); text(n, right - 8, Y(y), 9, "rgba(255,255,255,.55)", "center", 800); }
  if (on(F.MID)) text("MIDFIELD", LW / 2, Y(F.MID) + (flip() ? 5 : -5), 6, GOLD, "center", 800);
  for (const top of [F.MID, F.GOAL]) if (on(top - 2.5)) text("NO-RUN ZONE", right, Y(top - 2.5), 5, "rgba(255,255,255,.6)", "right");
  if (g.mode === "call" && on(P.los + E.RULES.RUSH)) text("RUSH LINE · 7 YARDS", left, Y(P.los + E.RULES.RUSH) + (flip() ? 4 : -4), 5, "rgba(255,255,255,.85)", "left");

  const live = g.mode === "live";
  if (us) {
    for (const o of P.off) {
      const who = g.lineup[o.i]; if (Y(o.y) < 8) continue;
      tag(who.tag || "QB", X(o.x), Y(o.y) + 8, o.role === "QB" ? GOLD : COLOR[o.role]);
    }
    if (S.tips && g.mode === "call") for (const d of P.def) {
      let s = "";
      if (d.role === "CB") s = (d.look.press ? "CLOSE" : "OFF") + (d.look.shade ? (d.look.shade < 0 ? " · INSIDE" : " · OUTSIDE") : "");
      else if (d.role === "S") s = d.deep ? "SAFETY DEEP" : "SAFETY UP";
      else s = d.rush ? "RUSHER" : "NO RUSH";
      if (on(d.y)) text(s, Math.max(22, Math.min(LW - 22, X(d.x))), Y(d.y) - 15, 5.5, "#ffffff", "center", 800);
    }
  } else {
    for (const d of P.def) if (d.human) tag("YOU", X(d.x), Y(d.y) + 8, GOLD);
    if (g.mode === "call") for (const d of P.def) if (!d.human && d.name && on(d.y)) text(d.name.toUpperCase(), X(d.x), Y(d.y) + 7, 5.5, "rgba(255,255,255,.9)", "center", 800);
  }
  if (live && P.phase === "pocket" && !us && P.t < 0.8) text("HIKE!", LW / 2, LH / 2, 18, "#ffffff", "center", 800);
}

function frame(now) {
  const g = S.g;
  if (!g || !cv || !cv.isConnected) return;
  raf = requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (S.hike && now >= S.hike) { S.hike = 0; E.snap(g); }
  const before = g.mode;
  E.tick(g, dt);
  while (g.events.length) { const ev = g.events.shift(); showFlash((ev.by === "them" ? "VISITORS: " : "") + E.SPECIALS[ev.id].name.toUpperCase() + "!", ev.by === "us", 900); S.key = ""; }
  const P = g.play, key = [g.mode, g.poss, P.phase, g.idx, g.drive.down, g.drive.phase, g.role, P.armed.fire, ...E.SPECIAL_IDS.map((id) => +E.canUse(g, id))].join("|");
  if (key !== S.key) {
    S.key = key; renderPanel();
    if (before === "live" && g.mode === "dead") {
      const r = g.result, word = r.kind === "down" && r.how === "out" ? "OUT OF BOUNDS" : r.end === "xp" ? (r.good ? "GOOD!" : "NO GOOD") : FLASH[r.kind];
      showFlash(word, r.kind === "td" || r.good);
    }
  }
  if (S.flash && now > S.flash) { S.flash = null; $("flash").hidden = true; }
  if (g.mode === "live" && P.phase === "pocket") $("clock-bar").style.width = Math.max(0, 100 * (1 - P.t / E.RULES.CLOCK)) + "%";
  const want = camTarget();
  S.cam += (want - S.cam) * Math.min(1, dt * (g.mode === "call" ? 5 : 7));
  if (Math.abs(want - S.cam) < 0.02) S.cam = want;
  drawField(); drawRoutes(); drawPlayers(now / 1000);
  c.imageSmoothingEnabled = false;
  c.drawImage(buf, 0, 0, LW, LH, 0, 0, LW * K, LH * K);
  drawLabels();
}

// ---- Final whistle ----
async function finish() {
  const g = S.g, r = E.summary(g);
  cancelAnimationFrame(raf); S.g = null;
  const head = r.result === "win" ? "Rams win" : r.result === "loss" ? "Visitors win" : "It's a tie";
  const stat = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
  S.root.innerHTML = `<div class="home final">
    <header class="top"><a class="exit" href="/">&larr; Team site</a></header>
    <div class="title"><img src="/rams.webp" alt=""><div><p class="over">Final score</p><h1>${head}</h1><p class="scoreline">Rams ${r.us} <i>:</i> ${r.them} Visitors</p></div></div>
    <section class="card"><h2>Your game</h2><div class="stats">
      ${stat(`${r.comp}/${r.att}`, "Passes completed")}${stat(r.att ? Math.round((100 * r.comp) / r.att) + "%" : "0%", "Completion rate")}${stat(r.yds, "Passing yards")}
      ${stat(r.td, "Touchdowns")}${stat(r.int, "Interceptions thrown")}${stat(r.pulls, "Flags you pulled")}${stat(r.sacks, "Quarterback flags")}${stat(r.picks, "Your interceptions")}${stat(r.breakups, "Passes knocked down")}</div>
      <p class="quiet" id="save-note">Saving your result…</p>
      <button type="button" class="btn solid big" id="again">Play again</button></section>
    <section class="card"><h2>Leaderboard</h2><div id="board">${boardHtml(S.board)}</div></section></div>`;
  $("again").onclick = play;
  window.scrollTo(0, 0);
  if (S.board && S.board.canSave === false) { $("save-note").textContent = "Guests can play, but their results are not saved on the leaderboard."; return; }
  try {
    const { breakups, result, ...body } = r;
    S.board = await api("/api/game", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const me = S.board.me;
    $("save-note").textContent = me ? `Saved. Your record is ${record(me)}${me.place ? `, number ${me.place} on the board` : ""}.` : "Saved.";
  } catch (err) {
    $("save-note").textContent = `This result was not saved. ${err.message}`;
  }
  if ($("board")) $("board").innerHTML = boardHtml(S.board);
}
