// Rams Drive: the picture of the field. You look up the field from behind and above your own team, the
// way you would line up on it, with the far end zone at the top. The play itself lives in engine.js (in
// yards, seen from straight above); this file only turns those positions into a drawing.
//
// "View" coordinates: x 0-30 across, y 0-70 away from you. Your end zone is always the near one. When the
// Visitors have the ball the field is turned around, so view = (30 - x, 70 - y).
import * as E from "./engine.js";
import * as A from "./art.js";

export const COLOR = { X: "#4cc9ff", Y: "#ff9d42", C: "#f4f6fb", Z: "#ff78b9" };
const GOLD = "#f2c81e", NAVY = "#081633";
const W = E.FIELD.W, L = E.FIELD.L;
// The camera: 16 yards up, 14 yards behind your own player (18 behind the line of scrimmage on offense),
// tipped 35 degrees down. FIT is how many yards of field fill the screen from side to side at the line.
const TILT = (35 * Math.PI) / 180, SIN = Math.sin(TILT), COS = Math.cos(TILT), CAM_H = 16, BACK = 14, FIT = 28;
const TALL = 3; // how tall a player is drawn, in yards
const hash = (a, b = 0, c = 0) => { let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

export function createView(cv, opt = {}) {
  const c = cv.getContext("2d"), props = A.props(), fans = { home: A.crowd("home"), away: A.crowd("away") };
  let LW = 270, LH = 330, K = 3, F = 200, CX = 135, CY = 200, horizon = 0, flip = false, cheer = 0, t = 0, sm = 1;
  const cam = { x: 15, y: -17 }, parts = [], confetti = [], ghosts = [];
  let banner = null, call = null;
  const tiles = {};
  const tile = (str, col) => tiles[str + col] || (tiles[str + col] = A.textTile(str, col));

  function resize(w, h) {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    K = Math.max(2, Math.round((w * dpr) / 270));
    LW = Math.floor((w * dpr) / K); LH = Math.floor((h * dpr) / K);
    cv.width = LW * K; cv.height = LH * K;
    cv.style.width = (LW * K) / dpr + "px"; cv.style.height = (LH * K) / dpr + "px";
    sm = Math.max(2, Math.round(K * 0.7)) / K; // small print: a whole number of screen pixels per dot
    F = (LW * ((BACK + 4) * COS + CAM_H * SIN)) / FIT;
    CX = LW / 2;
    const q = (BACK * SIN - CAM_H * COS) / (BACK * COS + CAM_H * SIN); // where your own player stands
    CY = LH - Math.round(LW * 0.27) + F * q;
    horizon = CY - F * Math.tan(TILT);
  }

  // ---- From the field to the screen and back ----
  const tv = (p) => (flip ? [W - p.x, L - p.y] : [p.x, p.y]);
  function proj(x, y, z = 0) {
    const dx = x - cam.x, dy = y - cam.y, dz = z - CAM_H, depth = Math.max(1.5, dy * COS - dz * SIN), s = F / depth;
    return [CX + dx * s, CY - (dy * SIN + dz * COS) * s, s];
  }
  // A point on the screen (in CSS pixels, from the page) to a spot on the grass.
  function ground(clientX, clientY) {
    const r = cv.getBoundingClientRect(), sx = ((clientX - r.left) / r.width) * LW, sy = ((clientY - r.top) / r.height) * LH;
    const q = (CY - sy) / F, den = SIN - q * COS;
    if (den < 0.03) return null;
    const dy = (CAM_H * (q * SIN + COS)) / den, depth = dy * COS + CAM_H * SIN, x = cam.x + ((sx - CX) / F) * depth, y = cam.y + dy;
    return flip ? { x: W - x, y: L - y } : { x, y };
  }
  // The receiver whose picture is closest to a tap, however far away the tap is.
  function nearestOnScreen(clientX, clientY, list) {
    const r = cv.getBoundingClientRect(), sx = ((clientX - r.left) / r.width) * LW, sy = ((clientY - r.top) / r.height) * LH;
    let best = null, d = 1e9;
    for (const o of list) { const [x, y, s] = proj(...tv(o)); const dd = Math.hypot(x - sx, y - s * TALL * 0.5 - sy); if (dd < d) { d = dd; best = o; } }
    return best;
  }

  function camTarget(g) {
    const P = g.play;
    let fy, fx = 15;
    if (!flip) {
      const qb = P.off[0];
      fy = Math.min(P.los - 4, qb.y);
      if (P.phase === "air") { fy = Math.max(fy, P.ball.y - 13); fx = P.ball.x; }
      if (P.carrier && (P.phase === "run" || P.phase === "done")) { fy = Math.max(fy, P.carrier.y - 9); fx = P.carrier.x; }
    } else {
      const me = P.def.find((d) => d.human) || P.def[3];
      fy = L - (g.mode === "call" ? me.y0 : me.y); fx = W - me.x;
      if (P.carrier) fy = Math.min(fy, L - P.carrier.y - 4);
      fy = Math.min(fy, L - P.los - 9);
    }
    return { x: 15 + (fx - 15) * 0.3, y: fy - BACK };
  }

  // ---- Drawing helpers ----
  function poly(pts, fill) {
    c.beginPath();
    pts.forEach((p, i) => { const [x, y] = proj(p[0], p[1], p[2] || 0); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
    c.closePath(); c.fillStyle = fill; c.fill();
  }
  const rect = (x0, y0, x1, y1, fill, z = 0) => poly([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], fill);
  // A small picture painted flat on the grass: centre (x, y), w yards wide, h yards deep.
  function decal(img, x, y, w, h, alpha = 1) {
    const far = proj(x, y + h / 2), near = proj(x, y - h / 2), l = proj(x - w / 2, y), r = proj(x + w / 2, y);
    if (far[1] > LH + 40 || near[1] < -40 || r[0] < -40 || l[0] > LW + 40) return;
    const ux = (r[0] - l[0]) / img.width, vx = (near[0] - far[0]) / img.height, vy = (near[1] - far[1]) / img.height;
    c.save();
    c.globalAlpha = alpha;
    c.setTransform(K * ux, 0, K * vx, K * vy, K * (far[0] - (ux * img.width) / 2), K * far[1]);
    c.drawImage(img, 0, 0);
    c.restore();
  }
  function word(str, x, y, letterW, letterH, col, alpha) {
    const n = str.length, step = letterW * 1.2, x0 = x - ((n - 1) * step) / 2;
    [...str].forEach((ch, i) => { if (ch !== " ") decal(tile(ch, col), x0 + i * step, y, letterW, letterH, alpha); });
  }
  function billboard(img, x, y, z, yards, mirror = false, alpha = 1) {
    const [sx, sy, s] = proj(x, y, z), k = (s * yards) / img.height, w = img.width * k, h = img.height * k;
    if (sy < -10 || sy - h > LH || sx + w < 0 || sx - w > LW) return;
    if (alpha !== 1) c.globalAlpha = alpha;
    if (mirror) { c.save(); c.translate(sx, sy); c.scale(-1, 1); c.drawImage(img, -w / 2, -h, w, h); c.restore(); } else c.drawImage(img, sx - w / 2, sy - h, w, h);
    if (alpha !== 1) c.globalAlpha = 1;
  }

  // ---- Sky, sea and hills behind the stadium ----
  function backdrop() {
    const hz = Math.round(horizon);
    if (hz > 0) {
      const sky = c.createLinearGradient(0, 0, 0, hz);
      sky.addColorStop(0, "#58a7e6"); sky.addColorStop(1, "#d3ecf8");
      c.fillStyle = sky; c.fillRect(0, 0, LW, hz);
      c.fillStyle = "#2c7db6"; c.fillRect(0, hz - 7, LW, 7);
      c.fillStyle = "#7fbfe3"; for (let x = (-cam.x * 2) % 23; x < LW; x += 23) c.fillRect(Math.round(x), hz - 5 + (Math.round(x) % 3), 9, 1);
      const off = cam.x * 3;
      for (let x = 0; x < LW; x += 2) {
        const u = x + off, far = 9 + Math.sin(u / 37) * 5 + Math.sin(u / 13) * 2, near = 5 + Math.sin(u / 21 + 2) * 4 + Math.sin(u / 7) * 1.5;
        c.fillStyle = "#6f9a7c"; c.fillRect(x, hz - Math.round(far) - 2, 2, Math.round(far) + 2);
        c.fillStyle = "#4d8257"; c.fillRect(x, hz - Math.round(near), 2, Math.round(near));
      }
    }
    c.fillStyle = "#2a6a39"; c.fillRect(0, Math.max(0, hz), LW, LH - Math.max(0, hz));
  }

  // ---- The stands and the people in them ----
  const ROWS = 6;
  function stands(live) {
    const y0 = cam.y + 4, y1 = L + 28, up = cheer > t;
    const person = (x, y, z, n, set) => { const pick = set[Math.floor(hash(n, 7) * set.length)], wave = up ? (Math.floor(t * 6 + hash(n) * 4) & 1) : hash(n, Math.floor(t / 1.7)) < 0.05 ? 1 : 0; billboard(pick[wave], x, y, z, 2.3); };
    // Palms behind everything.
    for (let y = Math.ceil(y0 / 16) * 16; y < y1; y += 16) for (const x of [-24, W + 24]) billboard(props.palm, x, y + 5, 0, 15);
    for (let x = -16; x <= W + 16; x += 12) billboard(props.palm, x, L + 22, 0, 15);
    // The far end.
    for (let r = ROWS - 1; r >= 0; r--) {
      const y = L + 6 + r * 1.3, z = 1.2 + r;
      poly([[-5, y, z], [W + 5, y, z], [W + 5, y + 1.3, z + 1], [-5, y + 1.3, z + 1]], r & 1 ? "#aab3c2" : "#c3cad6");
      for (let k = 0; k < 24; k++) { const n = 9000 + r * 100 + k; if (hash(n, 3) < 0.7) person(-4 + k * 1.65 + hash(n, 5) * 0.6, y + 0.3, z, n, k < 12 ? fans.home : fans.away); }
    }
    poly([[-5, L + 6, 0], [W + 5, L + 6, 0], [W + 5, L + 6, 1.2], [-5, L + 6, 1.2]], "#1b3f86");
    poly([[-5, L + 6, 0.9], [W + 5, L + 6, 0.9], [W + 5, L + 6, 1.2], [-5, L + 6, 1.2]], GOLD);
    // Both sidelines.
    for (const side of [-1, 1]) {
      const xr = (r) => (side < 0 ? -7 - r * 1.3 : W + 7 + r * 1.3);
      for (let r = ROWS - 1; r >= 0; r--) {
        const z = 1.2 + r;
        poly([[xr(r), y0, z], [xr(r), y1 - 22, z], [xr(r + 1), y1 - 22, z + 1], [xr(r + 1), y0, z + 1]], r & 1 ? "#a2abba" : "#bcc4d1");
        for (let k = Math.floor((y1 - 22) / 1.7); k * 1.7 > y0; k--) { const n = (side + 2) * 3000 + r * 200 + k; if (hash(n, 3) < 0.66) person(xr(r) + side * 0.4, k * 1.7 + hash(n, 5) * 0.7, z, n, side < 0 ? fans.home : fans.away); }
      }
      poly([[xr(0), y0, 0], [xr(0), y1 - 22, 0], [xr(0), y1 - 22, 1.2], [xr(0), y0, 1.2]], side < 0 ? "#1b3f86" : "#7d2429");
      poly([[xr(0), y0, 0.9], [xr(0), y1 - 22, 0.9], [xr(0), y1 - 22, 1.2], [xr(0), y0, 1.2]], side < 0 ? GOLD : "#f1f3f8");
    }
  }

  // ---- The field ----
  function field(g) {
    const P = g.play, near = Math.max(-3, cam.y + 3);
    rect(-3.5, -3.5, W + 3.5, L + 3.5, "#2f7a41");
    for (let y = Math.max(0, Math.floor(near / 5) * 5); y < L; y += 5) {
      const band = (y / 5) & 1, ez = y < 10 ? 1 : y >= 60 ? 2 : 0;
      rect(0, Math.max(y, near), W, y + 5, ez === 1 ? (band ? "#2452a8" : "#2a5cb8") : ez === 2 ? (band ? "#8b2a2f" : "#983137") : band ? "#3f9a4f" : "#378c48");
    }
    // No-run zones: the 5 yards before midfield and before the goal line.
    for (const top of [E.FIELD.MID, E.FIELD.GOAL]) { const a = tv({ x: 0, y: top - E.RULES.NO_RUN })[1], z = tv({ x: 0, y: top })[1]; rect(0, Math.min(a, z), W, Math.max(a, z), "rgba(8,22,51,.16)"); }
    // Lines.
    const line = (y, w, col) => { if (y + w > near) rect(0, y - w / 2, W, y + w / 2, col); };
    for (let y = 15; y <= 55; y += 5) if (y !== 35) line(y, 0.16, "rgba(255,255,255,.8)");
    line(10, 0.34, "#ffffff"); line(60, 0.34, "#ffffff"); line(0.1, 0.3, "#ffffff"); line(L - 0.1, 0.3, "#ffffff");
    line(35, 0.36, GOLD);
    rect(-0.3, near, 0, L, "#ffffff"); rect(W, near, W + 0.3, L, "#ffffff");
    for (let y = Math.max(11, Math.ceil(near)); y < 60; y++) if (y % 5) for (const x of [0.3, 9.7, 19.7, W - 0.9]) rect(x, y - 0.05, x + 0.6, y + 0.05, "rgba(255,255,255,.7)");
    // Paint: numbers, the end zones and the middle of the field.
    for (const [y, n] of [[22.4, "10"], [32.4, "20"], [42.4, "20"], [52.4, "10"]]) for (const x of [4.6, W - 4.6]) decal(tile(n, "#ffffff"), x, y, 3.3, 2.4, 0.75);
    word("RAMS", 15, 5, 3.4, 4.6, GOLD, 0.95);
    word("VISITORS", 15, 65, 2.5, 4.2, "#f1f3f8", 0.9);
    const ctr = proj(15, 35), top = proj(15, 38.2), bot = proj(15, 31.8);
    if (bot[1] > 0 && top[1] < LH) {
      c.fillStyle = "#1d479a"; c.beginPath(); c.ellipse(ctr[0], (top[1] + bot[1]) / 2, 3.6 * ctr[2], (bot[1] - top[1]) / 2 * 1.12, 0, 0, 7); c.fill();
      c.fillStyle = GOLD; c.beginPath(); c.ellipse(ctr[0], (top[1] + bot[1]) / 2, 3.1 * ctr[2], (bot[1] - top[1]) / 2 * 0.97, 0, 0, 7); c.fill();
      if (opt.logo && opt.logo.complete && opt.logo.naturalWidth) decal(opt.logo, 15, 35, 5.6, 5.6 * (opt.logo.naturalHeight / opt.logo.naturalWidth), 1);
      else decal(tile("R", "#1d479a"), 15, 35, 2.6, 3.8, 1);
    }
    // Line of scrimmage (blue dashes) and, before the snap, where the rusher has to start.
    const los = tv({ x: 0, y: P.los })[1];
    if (P.phase !== "done" || !P.carrier) for (let x = 0; x < W; x += 1.5) rect(x, los - 0.14, x + 0.9, los + 0.14, "#7db4ff");
    if (g.mode === "call") { const ry = tv({ x: 0, y: P.los + E.RULES.RUSH })[1]; for (let x = 0.2; x < W; x += 1) rect(x, ry - 0.09, x + 0.45, ry + 0.09, "rgba(255,255,255,.9)"); }
  }

  function routes(g) {
    const P = g.play;
    if (g.poss !== "us" || !(g.mode === "call" || (g.mode === "live" && P.phase === "pocket"))) return;
    c.lineJoin = c.lineCap = "round";
    for (const o of P.off.slice(1)) {
      const pts = E.routePath(o.x0, o.y0, o.side, g.routes[o.role]), last = pts[pts.length - 1], prev = pts[pts.length - 2];
      // Long routes are drawn for their first 22 yards.
      const len = Math.hypot(last[0] - prev[0], last[1] - prev[1]), k = Math.min(1, 22 / Math.max(1, len));
      const end = [prev[0] + (last[0] - prev[0]) * k, prev[1] + (last[1] - prev[1]) * k], all = [...pts.slice(0, -1), end].map(([x, y]) => proj(...tv({ x, y })));
      c.globalAlpha = g.mode === "call" ? 0.95 : 0.4;
      for (const [w, col] of [[4, "rgba(8,22,51,.55)"], [2.2, COLOR[o.role]]]) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); all.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); }
      const e = all[all.length - 1];
      c.fillStyle = COLOR[o.role]; c.beginPath(); c.arc(e[0], e[1], 3, 0, 7); c.fill();
      c.globalAlpha = 1;
    }
  }

  // ---- Players ----
  // Which way she faces and what she is doing, from how she is moving.
  function stance(g, p, offense, mine) {
    const P = g.play, sgn = flip ? -1 : 1, vx = p.vx * sgn, vy = p.vy * sgn, sp = Math.hypot(vx, vy), home = mine ? "back" : "front";
    const done = P.phase === "done", r = g.result;
    let view = home, pose = "idle", frame = 0, mirror = false;
    if (sp > 0.7 && g.mode === "live") {
      pose = "run"; frame = Math.floor(t * 9 + (p.i || 0) * 1.3) & 3;
      const chase = !!P.carrier || offense;
      if (Math.abs(vx) > Math.abs(vy) * 1.25) { view = "side"; mirror = vx < 0; } else if (chase) view = vy > 0 ? "back" : "front";
    }
    if (g.mode === "call" && offense && p.role !== "QB") pose = "set";
    if (p.role === "QB") {
      if (P.phase === "pre" || P.phase === "pocket") { pose = "qb"; frame = sp > 0.7 ? 1 + (Math.floor(t * 9) & 1) * 2 : 0; view = home; if (P.t < P.fx.pump && g.mode === "live") pose = "throw"; }
      else if (P.phase === "air" && P.ball.t < 0.4) { pose = "throw"; view = home; }
    }
    if (P.phase === "air" && offense && p.i === P.target && P.ball.t / P.ball.T > 0.72) { pose = "catch"; view = home; }
    if (p === P.carrier && !done) pose = "carry";
    if (done && r) {
      const happy = r.kind === "td" || r.good ? offense : r.kind === "int" || r.kind === "sack" || r.how === "breakup" ? !offense : false;
      if (happy && (r.kind === "td" || p === P.near || p === P.puller || !offense === (r.kind === "int"))) { pose = "cheer"; frame = Math.floor(t * 5 + (p.i || 0)) & 1; view = home; }
      if (p === P.puller) { pose = "pull"; view = home; }
    }
    return { view, pose, frame, mirror };
  }

  function players(g, S) {
    const P = g.play, us = g.poss === "us", live = g.mode === "live", fx = P.fx, list = [];
    const lost = P.phase === "done" && g.result && g.result.how === "flag" ? P.carrier : null;
    P.off.forEach((o) => list.push({ p: o, offense: true, mine: us, look: us ? S.looks.us[o.i] : S.looks.them[o.i] }));
    P.def.forEach((d) => { const i = d.role === "CB" ? d.cover : d.human ? 0 : d.role === "S" ? 1 : us ? 0 : 1; list.push({ p: d, offense: false, mine: !us, look: us ? S.looks.them[i] : S.looks.us[d.human ? 0 : i === 0 ? 1 : i] }); });
    const things = list.map((e) => { const [x, y] = tv(e.p); return { ...e, x, y }; });
    // The sidelines: the rest of each team, a referee, and cones at the line of scrimmage.
    S.looks.subs.forEach((look, k) => things.push({ still: look, x: -2.4, y: 29 + k * 2.6, view: "side", mirror: false }));
    S.looks.them.slice(5).forEach((look, k) => things.push({ still: look, x: W + 2.4, y: 30 + k * 2.6, view: "side", mirror: true }));
    const losV = tv({ x: 0, y: P.los })[1];
    things.push({ still: S.looks.ref, x: W + 1.6, y: losV + 2.5, view: "side", mirror: true, ref: true });
    for (const x of [-0.9, W + 0.9]) things.push({ prop: props.cone, x, y: losV, yards: 1.3 });
    for (const y of [10, 60]) for (const x of [-0.5, W + 0.5]) things.push({ prop: props.cone, x, y, yards: 1.1 });
    if (P.phase === "air") { const [x, y] = tv(P.ball); things.push({ ball: true, x, y: y - 0.01 }); }
    for (const gh of ghosts) things.push({ ...gh, ghost: true });
    things.sort((a, z) => z.y - a.y);

    for (const e of things) {
      if (e.y < cam.y + 2) continue;
      const [sx, sy, s] = proj(e.x, e.y);
      if (e.prop) { billboard(e.prop, e.x, e.y, 0, e.yards); continue; }
      if (e.ghost) { billboard(e.img, e.x, e.y, 0, (TALL * A.SPR.h) / A.SPR.tall, e.mirror, e.alpha); continue; }
      if (e.ball) { drawBall(P, sx, sy, s); continue; }
      c.fillStyle = "rgba(0,0,0,.28)"; c.beginPath(); c.ellipse(sx, sy, s * 0.95, s * 0.36, 0, 0, 7); c.fill();
      if (e.still) {
        const td = P.phase === "done" && g.result && (g.result.kind === "td" || g.result.good);
        const pose = td && (e.ref || (e.still.team === "rams") === us) ? "cheer" : "idle";
        billboard(A.player(e.still, pose === "cheer" ? (e.ref ? "front" : "back") : e.view, pose, Math.floor(t * 5 + e.y) & 1), e.x, e.y - 0.02, 0, (TALL * A.SPR.h) / A.SPR.tall, e.mirror && pose !== "cheer");
        continue;
      }
      const p = e.p, st = stance(g, p, e.offense, e.mine), you = (us && p.role === "QB") || p.human;
      // A ring on the grass: gold for the player you control, her own colour for each receiver.
      const ring = you ? GOLD : us && e.offense ? COLOR[p.role] : "";
      if (ring) {
        const pulse = us && live && P.phase === "pocket" && !you ? 1 + 0.18 * Math.sin(t * 7) : 1;
        c.strokeStyle = ring; c.lineWidth = you ? 2 : 1.6; c.beginPath(); c.ellipse(sx, sy, s * 1.25 * pulse, s * 0.5 * pulse, 0, 0, 7); c.stroke();
      }
      const look = p === P.puller ? { ...e.look, flagHeld: A.TEAMS[e.mine ? "vis" : "rams"].flag } : e.look;
      const img = A.player(look, st.view, st.pose, st.frame, p === lost);
      const dashing = live && p === fx.dasher && P.t < fx.dash, turbo = live && p === P.carrier && P.tRun < fx.turbo;
      if ((dashing || turbo) && (!ghosts.length || t - ghosts[ghosts.length - 1].at > 0.045)) ghosts.push({ img, x: e.x, y: e.y, mirror: st.mirror, at: t, alpha: 0.5 });
      if (turbo && hash(Math.floor(t * 60)) < 0.6) spark(e.x, e.y, 0.2, GOLD, 0.5);
      billboard(img, e.x, e.y, 0, (TALL * A.SPR.h) / A.SPR.tall, st.mirror);
      const head = sy - s * TALL;
      // Freeze: the receivers are iced over.
      if (live && p.route && P.t >= fx.freezeFrom && P.t < fx.freeze && P.phase !== "run") {
        c.fillStyle = "rgba(160,225,255,.5)"; c.fillRect(sx - s * 1.1, head - 2, s * 2.2, s * TALL + 3);
        c.fillStyle = "#ffffff"; c.fillRect(sx - s * 1.1, head - 2, s * 0.5, 1); c.fillRect(sx + s * 0.4, head + s, s * 0.5, 1); c.fillRect(sx - s * 0.3, sy - 2, s * 0.6, 1);
        if (hash(Math.floor(t * 30), p.i) < 0.25) spark(e.x + (hash(t, 1) - 0.5) * 2, e.y, 2.5, "#dff5ff", 0.7, 0);
      }
      // Eagle Eye: a gold arrow over the receiver the ball is going to.
      if (live && fx.read === p.i && p.route && P.phase !== "run") {
        const ay = Math.round(head - 12 + Math.sin(t * 9) * 2), ax = Math.round(sx);
        c.fillStyle = NAVY; c.fillRect(ax - 5, ay - 1, 11, 4); c.fillStyle = GOLD;
        for (let k = 0; k < 5; k++) c.fillRect(ax - 4 + k, ay + k, 9 - k * 2, 1);
      }
      // Pump Fake: the defenders who bit on it.
      if (live && P.t < fx.pump && !e.offense && !p.human && (p.role !== "R" || !p.rush) && !P.carrier) A.pixText(c, "!", sx, head - 10, 1, GOLD, "center", NAVY);
      // Fire Pass switched on: flames around the ball in her hand.
      if (p.role === "QB" && P.armed.fire && us && (P.phase === "pre" || P.phase === "pocket") && hash(Math.floor(t * 40)) < 0.7) spark(e.x + 1.2, e.y, 2.9, hash(t) < 0.5 ? "#ff9b2f" : "#ffd23f", 0.4, 1.5);
    }
  }

  function drawBall(P, sx, sy, s) {
    const b = P.ball, k = b.t / b.T, h = 1.8 + Math.sin(Math.PI * k) * Math.min(5, b.len / 4), [vx, vy] = tv(b);
    c.fillStyle = "rgba(0,0,0,.3)"; c.beginPath(); c.ellipse(sx, sy, s * 0.5, s * 0.2, 0, 0, 7); c.fill();
    if (b.fire) { for (let n = 0; n < 2; n++) spark(vx + (hash(t, n) - 0.5) * 0.6, vy, h, ["#fff3a0", "#ffd23f", "#ff9b2f", "#ff5a1f"][Math.floor(hash(t, n + 9) * 4)], 0.45, 0.5); billboard(props.fireball[Math.floor(t * 14) & 1], vx, vy, h - 0.6, 1.6); }
    else billboard(props.ball[Math.floor(t * 10) & 1], vx, vy, h - 0.4, 0.95);
  }

  // ---- Sparks and confetti ----
  function spark(x, y, z, col, life = 0.5, rise = 0.6, size = 0.28) { if (parts.length < 400) parts.push({ x, y, z, vx: (Math.random() - 0.5) * 1.6, vy: (Math.random() - 0.5) * 1.6, vz: rise + Math.random(), col, life, max: life, size }); }
  // A burst at a spot on the field (engine coordinates): "catch", "flag", "ice", "fire", "boom".
  function burst(kind, p, col) {
    if (!p) return;
    const [x, y] = tv(p), n = kind === "boom" ? 26 : 12, cols = { catch: ["#ffffff", GOLD], flag: [col || "#ff4d43", "#ffffff"], ice: ["#dff5ff", "#9bdcff"], fire: ["#ff9b2f", "#ffd23f", "#ff5a1f"], boom: [GOLD, "#ffffff", "#7db4ff"] }[kind] || ["#ffffff"];
    for (let k = 0; k < n; k++) parts.push({ x, y, z: 1.6, vx: (Math.random() - 0.5) * 9, vy: (Math.random() - 0.5) * 9, vz: 2 + Math.random() * 6, col: cols[k % cols.length], life: 0.7, max: 0.7, size: 0.32, grav: 14 });
  }
  function party() { for (let k = 0; k < 70; k++) confetti.push({ x: Math.random() * LW, y: -Math.random() * 60, vx: (Math.random() - 0.5) * 20, vy: 50 + Math.random() * 60, col: [GOLD, "#2b63c9", "#ffffff", "#7db4ff"][k % 4], life: 2.6 }); }
  function effects(dt) {
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i]; p.life -= dt; if (p.life <= 0) { parts.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z = Math.max(0, p.z + p.vz * dt); if (p.grav) p.vz -= p.grav * dt;
      const [sx, sy, s] = proj(p.x, p.y, p.z), sz = Math.max(1, s * p.size);
      c.globalAlpha = Math.min(1, (p.life / p.max) * 1.6); c.fillStyle = p.col; c.fillRect(Math.round(sx - sz / 2), Math.round(sy - sz / 2), Math.ceil(sz), Math.ceil(sz));
    }
    for (let i = confetti.length - 1; i >= 0; i--) {
      const p = confetti[i]; p.life -= dt; p.x += (p.vx + Math.sin(t * 6 + i) * 14) * dt; p.y += p.vy * dt;
      if (p.life <= 0 || p.y > LH) { confetti.splice(i, 1); continue; }
      c.globalAlpha = Math.min(1, p.life); c.fillStyle = p.col; c.fillRect(Math.round(p.x), Math.round(p.y), 3, (i & 1) + 2);
    }
    c.globalAlpha = 1;
    for (let i = ghosts.length - 1; i >= 0; i--) { ghosts[i].alpha -= dt * 1.6; if (ghosts[i].alpha <= 0) ghosts.splice(i, 1); }
  }

  // ---- Words over the picture ----
  function tagBox(str, x, y, col, ink = NAVY) {
    const w = A.textWidth(str) + 6; x = Math.round(Math.max(w / 2 + 1, Math.min(LW - w / 2 - 1, x))); y = Math.round(y);
    c.fillStyle = NAVY; c.fillRect(x - w / 2 - 1, y - 1, w + 2, 13);
    c.fillStyle = col; c.fillRect(x - w / 2, y, w, 11);
    A.pixText(c, str, x, y + 2, 1, ink);
  }
  function labels(g, S) {
    const P = g.play, us = g.poss === "us", live = g.mode === "live", on = (sy) => sy > 14 && sy < LH - 6, DIM = "rgba(8,22,51,.75)";
    const at = (p) => { const [sx, sy, s] = proj(...tv(p)); return [sx, sy, sy - s * TALL, s]; };
    // Names of the lines, in small print at the edge of the field, when they matter to this play.
    if (g.mode === "call" && S.tips) {
      const edge = (str, wy, col, right) => { const [sx, sy] = proj(right ? W - 0.5 : 0.5, tv({ x: 0, y: wy })[1]); if (on(sy) && sy < LH - LW * 0.2) A.pixText(c, str, Math.max(3, Math.min(LW - 3, sx)), sy - 7 * sm - 2, sm, col, right ? "right" : "left", DIM); };
      for (const top of [E.FIELD.MID, E.FIELD.GOAL]) if (P.los >= top - 16 && P.los < top) edge("NO-RUN ZONE", top - 2.2, "#ffffff", true);
      if (g.drive.phase === "mid") edge("MIDFIELD", E.FIELD.MID + (flip ? -0.2 : 0.2), GOLD, false);
      edge("RUSH LINE", P.los + E.RULES.RUSH, "#ffffff", true);
    }
    if (us) {
      P.off.forEach((o) => {
        const [sx, sy, head, s] = at(o), who = g.lineup[o.i], col = o.role === "QB" ? GOLD : COLOR[o.role];
        if (!on(sy)) return;
        // Her name under her feet before the snap; a small arrow over her head once the ball is live.
        if (g.mode === "call") { if (o.role === "C") tagBox(who.first.slice(0, 8), sx + s * 1.5 + A.textWidth(who.first.slice(0, 8)) / 2 + 3, sy - s * 1.6, col); else tagBox(who.first.slice(0, 8), sx, sy + s * 0.55 + (o.role === "Y" ? 12 : 0), col); }
        else if (o.role !== "QB" && P.phase !== "run" && P.phase !== "done") { c.fillStyle = NAVY; c.fillRect(Math.round(sx) - 4, Math.round(head) - 9, 9, 6); c.fillStyle = col; for (let k = 0; k < 4; k++) c.fillRect(Math.round(sx) - 3 + k, Math.round(head) - 8 + k, 7 - k * 2, 1); }
      });
      // The coach's read on each defender.
      if (S.tips && g.mode === "call") for (const d of P.def) {
        const [sx, sy, head] = at(d); if (!on(sy)) continue;
        const two = d.role === "CB" ? [d.look.press ? "CLOSE" : "OFF", d.look.shade ? (d.look.shade < 0 ? "INSIDE" : "OUTSIDE") : ""] : d.role === "S" ? ["SAFETY", d.deep ? "DEEP" : "UP"] : [d.rush ? "RUSHER" : "NO RUSH", ""];
        const x = Math.max(16, Math.min(LW - 16, sx)), line = 7 * sm + 2;
        if (d.role === "R") { A.pixText(c, two[0], x, sy + 4, sm, d.rush ? "#ff8a80" : "#ffffff", "center", NAVY); continue; } // under her feet, clear of the others
        A.pixText(c, two[0], x, head - line * (two[1] ? 2 : 1) - 1, sm, "#ffffff", "center", NAVY); if (two[1]) A.pixText(c, two[1], x, head - line - 1, sm, "#ffe27a", "center", NAVY);
      }
    } else {
      for (const d of P.def) {
        const [sx, sy, head, s] = at(d); if (!on(sy)) continue;
        if (d.human) tagBox("YOU", sx, sy + s * 0.55, GOLD);
        else if (g.mode === "call" && d.name) A.pixText(c, d.name.slice(0, 8), sx, head - 7 * sm - 3, sm, "#ffffff", "center", NAVY);
      }
    }
    // Where your finger is pointing her.
    const aim = live && (g.input.steer || g.input.move || g.input.qb);
    if (aim) { const [sx, sy, s] = proj(...tv(aim)); c.strokeStyle = GOLD; c.lineWidth = 1.5; c.beginPath(); c.ellipse(sx, sy, s * 0.9 * (1 + 0.2 * Math.sin(t * 10)), s * 0.36, 0, 0, 7); c.stroke(); c.fillStyle = GOLD; c.fillRect(Math.round(sx) - 1, Math.round(sy) - 1, 2, 2); }
    // One line of help near the bottom, above the special move buttons.
    if (S.hint && S.tips && !(banner && t < banner.until)) { const w = A.textWidth(S.hint, sm) + 10, y = 22; c.fillStyle = "rgba(8,22,51,.8)"; c.fillRect(Math.round((LW - w) / 2), y - 3, Math.round(w), Math.round(7 * sm) + 6); A.pixText(c, S.hint, LW / 2, y, sm, "#ffffff"); }
    // The small call-out for a special move, and the big banner for the result of the play.
    if (call && t < call.until) {
      const k = Math.min(1, (t - call.at) * 8), y = Math.round(LH * 0.13), sc = A.textWidth(call.text, 2) < LW - 20 ? 2 : 1, w = A.textWidth(call.text, sc) + 16;
      c.fillStyle = call.col; c.fillRect(Math.round(LW / 2 - (w / 2) * k), y - 4, Math.round(w * k), 7 * sc + 8);
      if (k === 1) A.pixText(c, call.text, LW / 2, y, sc, NAVY);
    }
    if (banner && t < banner.until) {
      const k = Math.min(1, (t - banner.at) * 7), sc = Math.max(1, Math.min(3, Math.floor((LW - 24) / Math.max(1, A.textWidth(banner.text)))));
      const h = 7 * sc + (banner.sub ? 26 : 14), y = Math.round(LH * 0.25);
      c.fillStyle = "rgba(6,14,34,.82)"; c.fillRect(0, y, LW, Math.round(h * k));
      c.fillStyle = banner.col; c.fillRect(0, y - 2, LW, 2); c.fillRect(0, y + Math.round(h * k), LW, 2);
      if (k === 1) { A.pixText(c, banner.text, LW / 2, y + 7, sc, banner.col); if (banner.sub) A.pixText(c, banner.sub.slice(0, Math.floor(LW / 6) - 2), LW / 2, y + 7 * sc + 13, 1, "#dfe6f5"); }
    }
  }

  // ---- One frame ----
  function draw(S, now, dt, snapCam = false) {
    const g = S.g; t = now;
    flip = g.poss === "them";
    const want = camTarget(g);
    if (snapCam) { cam.x = want.x; cam.y = want.y; parts.length = 0; ghosts.length = 0; }
    else { const k = Math.min(1, dt * (g.mode === "call" ? 4 : 6)); cam.x += (want.x - cam.x) * k; cam.y += (want.y - cam.y) * k; }
    c.setTransform(K, 0, 0, K, 0, 0);
    c.imageSmoothingEnabled = false;
    backdrop(); stands(g.mode === "live"); field(g); routes(g); players(g, S); effects(dt); labels(g, S);
  }

  return {
    resize, draw, ground, nearestOnScreen, burst, party,
    banner(text, sub = "", col = "#ffffff", secs = 1.4) { banner = { text, sub, col, at: t, until: t + secs }; },
    callOut(text, col = GOLD, secs = 1) { call = { text, col, at: t, until: t + secs }; },
    clear() { banner = null; call = null; },
    cheer(secs = 2.5) { cheer = t + secs; },
    get size() { return { LW, LH, K }; },
  };
}
