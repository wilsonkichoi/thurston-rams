// Rams Drive: the picture of the field. You look up the field from behind and above your own team, the
// way you would line up on it, with the far end zone at the top. The play itself lives in engine.js (in
// yards, seen from straight above); this file only turns those positions into a drawing.
//
// "View" coordinates: x 0-30 across, y 0-70 away from you. Your end zone is always the near one. When the
// Visitors have the ball the field is turned around, so view = (30 - x, 70 - y).
import * as E from "./engine.js";
import * as A from "./art.js";

export const COLOR = { X: "#4cc9ff", Y: "#ff9d42", C: "#f4f6fb", Z: "#ff78b9" };
const GOLD = "#f2c81e", NAVY = "#081633", LIME = "#8dff6a";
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
  // Special moves: the comic panel on show, the move that has just landed, and a shake of the whole picture.
  let cut = null, boost = null, ox = 0, oy = 0, pad = 0, padWant = 0, dots = 1, topPad = 0;
  let pop = null; // the team boost going off: { at }. The play holds still for the first POP_HOLD seconds of it.
  const shaking = { until: 0, secs: 1, amp: 0 };
  const calm = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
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
    CX = LW / 2; dots = dpr / K;
    place();
  }
  // Your own player stands a little above the buttons that lie over the bottom of the field.
  function place() {
    const q = (BACK * SIN - CAM_H * COS) / (BACK * COS + CAM_H * SIN);
    CY = LH - Math.max(Math.round(LW * 0.31), Math.round(pad * dots + LW * 0.1)) + F * q;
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
  // A spot on the grass to a point on the page (CSS pixels), the other way round.
  function screen(p) {
    const r = cv.getBoundingClientRect(), [sx, sy] = proj(...tv(p));
    return { x: r.left + (sx / LW) * r.width, y: r.top + (sy / LH) * r.height };
  }
  // Whose picture is closest to a tap? Nobody, if the closest is further away than `max` (in page pixels).
  function nearestOnScreen(clientX, clientY, list, max = Infinity) {
    const r = cv.getBoundingClientRect(), sx = ((clientX - r.left) / r.width) * LW, sy = ((clientY - r.top) / r.height) * LH;
    let best = null, d = (max * LW) / r.width;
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
      // A pass thrown over your head: step back so that the spot where it comes down is in the picture.
      if (P.phase === "air" || (P.phase === "done" && P.ball && !P.carrier)) fy = Math.min(fy, L - P.ball.to.y - 5);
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
    c.setTransform(K * ux, 0, K * vx, K * vy, K * (far[0] - (ux * img.width) / 2 + ox), K * (far[1] + oy));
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
    // Your target: a dotted gold line from your quarterback to her, before the snap.
    const tgt = g.mode === "call" && g.target ? P.off.find((o) => o.role === g.target) : null;
    if (tgt) {
      const [ax, ay] = proj(...tv(P.off[0])), [bx, by] = proj(...tv(tgt));
      c.setLineDash([2, 5]); c.lineDashOffset = -t * 14; c.strokeStyle = GOLD; c.lineWidth = 2;
      c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke();
      c.setLineDash([]); c.lineDashOffset = 0;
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
      // Your target stands on a second, bigger gold ring that pulses.
      if (us && e.offense && p.role === g.target && (g.mode === "call" || P.phase === "pocket")) {
        const k = 1.75 + 0.2 * Math.sin(t * 6);
        c.fillStyle = "rgba(242,200,30,.3)"; c.strokeStyle = GOLD; c.lineWidth = 2.5; c.beginPath(); c.ellipse(sx, sy, s * k, s * 0.4 * k, 0, 0, 7); c.fill(); c.stroke();
      }
      if (ring) {
        const pulse = us && live && P.phase === "pocket" && !you ? 1 + 0.18 * Math.sin(t * 7) : 1;
        c.strokeStyle = ring; c.lineWidth = you ? 2 : 1.6; c.beginPath(); c.ellipse(sx, sy, s * 1.25 * pulse, s * 0.5 * pulse, 0, 0, 7); c.stroke();
      }
      const look = p === P.puller ? { ...e.look, flagHeld: A.TEAMS[e.mine ? "vis" : "rams"].flag } : e.look;
      const img = A.player(look, st.view, st.pose, st.frame, p === lost);
      const dashing = live && p === fx.dasher && P.t < fx.dash, turbo = live && p === P.carrier && P.tRun < fx.turbo;
      if ((dashing || turbo) && (!ghosts.length || t - ghosts[ghosts.length - 1].at > 0.045)) ghosts.push({ img, x: e.x, y: e.y, mirror: st.mirror, at: t, alpha: 0.5 });
      if (turbo || dashing) { c.fillStyle = (turbo ? "rgba(255,214,46," : "rgba(90,210,255,") + (0.4 + 0.15 * Math.sin(t * 30)) + ")"; c.beginPath(); c.ellipse(sx, sy, s * 2.1, s * 0.85, 0, 0, 7); c.fill(); }
      // Team boost: every one of your players stands in a green glow and throws sparks for as long as it
      // lasts, and a ring bursts out from under her feet at the moment it goes off. Nobody glows before that:
      // until the bar is full a tap changes nobody's speed.
      const boosted = live && e.mine && g.boost.left > 0;
      if (boosted) {
        c.fillStyle = "rgba(141,255,106," + (0.4 + 0.14 * Math.sin(t * 24 + (p.i || 0))) + ")"; c.beginPath(); c.ellipse(sx, sy, s * 1.9, s * 0.76, 0, 0, 7); c.fill();
        const u = pop ? (t - pop.at) / 0.6 : 1;
        if (u >= 0 && u < 1) { c.strokeStyle = "rgba(217,255,122," + (1 - u) + ")"; c.lineWidth = 3; c.beginPath(); c.ellipse(sx, sy, s * (1.4 + 4 * u), s * (0.56 + 1.6 * u), 0, 0, 7); c.stroke(); }
        if (!held(g) && hash(Math.floor(t * 60), p.i || 0, e.offense ? 1 : 2) < 0.35) spark(e.x + (hash(t, 5) - 0.5) * 1.2, e.y, 0.4 + hash(t, 6) * 1.8, hash(t, 7) < 0.5 ? LIME : "#ffffff", 0.45, 1.2, 0.3);
      }
      if (turbo) for (let n = 0; n < 2; n++) spark(e.x + (hash(t, n) - 0.5) * 1.4, e.y - 0.4, 0.3 + hash(t, n + 4) * 1.6, n ? "#ffffff" : GOLD, 0.55, 0.4, 0.34);
      if (dashing && hash(Math.floor(t * 60)) < 0.8) spark(e.x, e.y, 1.2, "#8fe3ff", 0.45, 0.2, 0.3);
      billboard(img, e.x, e.y, 0, (TALL * A.SPR.h) / A.SPR.tall, st.mirror);
      const head = sy - s * TALL;
      // Team boost: two green arrows over her head, pointing the way she is going faster: up.
      if (boosted) {
        const ax = Math.round(sx), ay = Math.round(head - 21 - ((t * 14 + (p.i || 0) * 2) % 5));
        for (const [col, o] of [[NAVY, 1], [LIME, 0]]) { c.fillStyle = col; for (const dy of [0, 5]) for (let k = 0; k < 4; k++) { c.fillRect(ax - k - o, ay + dy + k - o, 1 + o * 2, 2 + o * 2); c.fillRect(ax + k - o, ay + dy + k - o, 1 + o * 2, 2 + o * 2); } }
      }
      // Freeze: the receivers are iced over.
      if (live && p.route && P.t >= fx.freezeFrom && P.t < fx.freeze && P.phase !== "run") {
        c.fillStyle = "rgba(160,225,255,.5)"; c.fillRect(sx - s * 1.1, head - 2, s * 2.2, s * TALL + 3);
        c.fillStyle = "#ffffff"; c.fillRect(sx - s * 1.1, head - 2, s * 0.5, 1); c.fillRect(sx + s * 0.4, head + s, s * 0.5, 1); c.fillRect(sx - s * 0.3, sy - 2, s * 0.6, 1);
        if (hash(Math.floor(t * 30), p.i) < 0.25) spark(e.x + (hash(t, 1) - 0.5) * 2, e.y, 2.5, "#dff5ff", 0.7, 0);
      }
      // Eagle Eye: a target on the grass and a big gold arrow over the receiver the ball is going to.
      if (live && fx.read === p.i && p.route && P.phase !== "run") {
        const ay = Math.round(head - 17 + Math.sin(t * 9) * 3), ax = Math.round(sx), beat = 1 + 0.25 * Math.sin(t * 12);
        c.strokeStyle = GOLD; c.lineWidth = 2; c.beginPath(); c.ellipse(sx, sy, s * 1.7 * beat, s * 0.68 * beat, 0, 0, 7); c.stroke();
        c.strokeStyle = "#ffffff"; c.lineWidth = 1; c.beginPath(); c.ellipse(sx, sy, s * 2.3 * beat, s * 0.92 * beat, 0, 0, 7); c.stroke();
        c.fillStyle = NAVY; c.fillRect(ax - 4, ay - 6, 9, 8); for (let k = 0; k < 8; k++) c.fillRect(ax - 8 + k, ay + 1 + k, 17 - k * 2, 2);
        c.fillStyle = GOLD; c.fillRect(ax - 3, ay - 5, 7, 7); for (let k = 0; k < 7; k++) c.fillRect(ax - 7 + k, ay + 2 + k, 15 - k * 2, 1);
      }
      // Pump Fake: the defenders who bit on it stand there seeing stars.
      // Knocked down by Turbo or a Fire Pass: the same stars, in red, until she gets up.
      if (live && P.t < (p.stun || 0)) {
        A.pixText(c, "X-X", sx + Math.round(Math.sin(t * 30 + p.x) * 1.5), head - 18, 2, "#ff6b61", "center", NAVY);
        for (let n = 0; n < 3; n++) { const a = t * 9 + n * 2.1; c.fillStyle = n ? "#ffffff" : "#ffe45c"; c.fillRect(Math.round(sx + Math.cos(a) * s * 1.2), Math.round(head + 2 + Math.sin(a) * s * 0.35), 2, 2); }
      } else if (live && P.t < fx.pump && !e.offense && !p.human && !P.carrier) {
        A.pixText(c, "?!", sx + Math.round(Math.sin(t * 30 + p.x) * 1.5), head - 18, 2, "#ffe45c", "center", NAVY);
        for (let n = 0; n < 3; n++) { const a = t * 7 + n * 2.1; c.fillStyle = n ? "#ffffff" : "#c9b3ff"; c.fillRect(Math.round(sx + Math.cos(a) * s * 1.2), Math.round(head + 2 + Math.sin(a) * s * 0.35), 2, 2); }
      }
      // Their Eagle Eye: every defender has seen your throw coming.
      if (live && fx.jump && us && !e.offense && P.phase === "air") A.pixText(c, "!!", sx, head - 11, 1, "#ff6b61", "center", NAVY);
      // Fire Pass switched on: the ball burns in her hand.
      if (p.role === "QB" && P.armed.fire && us && (P.phase === "pre" || P.phase === "pocket")) {
        c.fillStyle = "rgba(255,140,30," + (0.22 + 0.1 * Math.sin(t * 14)) + ")"; c.beginPath(); c.ellipse(sx, sy, s * 2, s * 0.8, 0, 0, 7); c.fill();
        for (let n = 0; n < 2; n++) spark(e.x + 1.2 + (hash(t, n) - 0.5) * 0.8, e.y, 2.6, ["#ff5a1f", "#ff9b2f", "#ffd23f"][Math.floor(hash(t, n + 3) * 3)], 0.5, 2.2, 0.36);
      }
    }
  }

  function drawBall(P, sx, sy, s) {
    const b = P.ball, k = b.t / b.T, h = 1.8 + Math.sin(Math.PI * k) * Math.min(5, b.len / 4), [vx, vy] = tv(b);
    c.fillStyle = "rgba(0,0,0,.3)"; c.beginPath(); c.ellipse(sx, sy, s * 0.5, s * 0.2, 0, 0, 7); c.fill();
    if (b.fire) {
      // A comet: light on the grass under it, a long tail of flame behind it.
      c.fillStyle = "rgba(255,150,40," + (0.3 + 0.12 * Math.sin(t * 30)) + ")"; c.beginPath(); c.ellipse(sx, sy, s * 2.6, s * 1.05, 0, 0, 7); c.fill();
      for (let n = 0; n < 5; n++) spark(vx + (hash(t, n) - 0.5) * 1.1, vy - hash(t, n + 5) * 0.8, h + (hash(t, n + 2) - 0.5), ["#fff3a0", "#ffd23f", "#ff9b2f", "#ff5a1f"][Math.floor(hash(t, n + 9) * 4)], 0.75, 0.3, 0.3 + hash(t, n + 7) * 0.4);
      const beat = 1 + 0.15 * Math.sin(t * 40);
      billboard(props.fireball[Math.floor(t * 14) & 1], vx, vy, h - 1.5, 3.4 * beat, false, 0.45);
      billboard(props.fireball[Math.floor(t * 14) & 1], vx, vy, h - 1, 2.4);
    }
    else billboard(props.ball[Math.floor(t * 10) & 1], vx, vy, h - 0.4, 0.95);
  }

  // ---- Sparks and confetti ----
  function spark(x, y, z, col, life = 0.5, rise = 0.6, size = 0.28) { if (parts.length < 400) parts.push({ x, y, z, vx: (Math.random() - 0.5) * 1.6, vy: (Math.random() - 0.5) * 1.6, vz: rise + Math.random(), col, life, max: life, size }); }
  // A burst at a spot on the field (engine coordinates): "catch", "flag", "ice", "fire", "boom", and "pep"
  // (green sparks off each of your players when the team boost goes off).
  function burst(kind, p, col) {
    if (!p) return;
    const [x, y] = tv(p), n = kind === "boom" ? 26 : 12, cols = { catch: ["#ffffff", GOLD], flag: [col || "#ff4d43", "#ffffff"], ice: ["#dff5ff", "#9bdcff"], fire: ["#ff9b2f", "#ffd23f", "#ff5a1f"], boom: [GOLD, "#ffffff", "#7db4ff"], pep: [LIME, "#ffffff", "#d9ff7a"] }[kind] || ["#ffffff"];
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

  // ---- Special moves: the whole screen joins in ----
  // Streaks down (or up) both edges of the screen, for speed.
  function streaks(col, dir, n = 26) {
    for (let i = 0; i < n; i++) {
      const len = 30 + hash(i, 1) * 80, x = Math.round(i & 1 ? LW - hash(i, 2) ** 1.6 * LW * 0.36 : hash(i, 2) ** 1.6 * LW * 0.36), run = hash(i, 3) * LH + t * (560 + hash(i, 4) * 560);
      const y = dir > 0 ? (run % (LH + len)) - len : LH - (run % (LH + len));
      c.globalAlpha = 0.35 + hash(i, 5) * 0.5; c.fillStyle = i % 3 ? col : "#ffffff"; c.fillRect(x, Math.round(y), 2 + (i % 3 === 0), Math.round(len));
    }
    c.globalAlpha = 1;
  }
  function glowEdges(rgb, a) {
    const gr = c.createRadialGradient(LW / 2, LH / 2, Math.min(LW, LH) * 0.34, LW / 2, LH / 2, Math.max(LW, LH) * 0.72);
    gr.addColorStop(0, "rgba(" + rgb + ",0)"); gr.addColorStop(1, "rgba(" + rgb + "," + a + ")");
    c.fillStyle = gr; c.fillRect(0, 0, LW, LH);
  }
  function drama(g) {
    const P = g.play, fx = P.fx;
    if (g.mode !== "live" && !(g.mode === "call" && boost)) return;
    const live = g.mode === "live", since = boost ? t - boost.at : 99;
    // Fire Pass in the air: the edges of the screen glow.
    if (live && P.phase === "air" && P.ball.fire) glowEdges("255,96,20", 0.42 + 0.1 * Math.sin(t * 22));
    // Turbo and Flag Dash: speed lines. The field rushes past the way she is running.
    if (live && P.carrier && P.phase === "run" && P.tRun < fx.turbo) { glowEdges("255,214,46", 0.34); streaks("#ffe27a", flip ? -1 : 1); }
    if (live && fx.dasher && P.t < fx.dash) { glowEdges("60,200,255", 0.34); streaks("#8fe3ff", fx.dasher.human ? 1 : -1); }
    // Team boost: green at the edges and the field rushing by, for as long as it lasts.
    if (live && g.boost.left > 0) { glowEdges("141,255,106", 0.34 + 0.1 * Math.sin(t * 16)); if (!held(g)) streaks("#b9ff9e", 1, 20); }
    // Freeze: the picture ices over and it snows.
    if (live && fx.freeze > 0 && P.t >= fx.freezeFrom && P.t < fx.freeze && P.phase !== "run") {
      c.fillStyle = "rgba(150,220,255,.2)"; c.fillRect(0, 0, LW, LH); glowEdges("225,246,255", 0.6);
      for (let i = 0; i < 46; i++) { const x = (hash(i, 1) * LW + Math.sin(t * 2 + i) * 6) % LW, y = (hash(i, 2) * LH + t * (26 + hash(i, 3) * 50)) % LH, big = i % 5 === 0; c.fillStyle = "#ffffff"; c.fillRect(Math.round(x), Math.round(y), big ? 2 : 1, big ? 2 : 1); }
      for (let i = 0; i < 9; i++) for (const side of [0, 1]) { const len = 8 + hash(i, side, 7) * 22, y = Math.round((i + 0.5) * (LH / 9) + hash(i, side) * 9); c.fillStyle = "rgba(255,255,255,.75)"; c.fillRect(side ? LW - Math.round(len) : 0, y, Math.round(len), 1); c.fillRect(side ? LW - Math.round(len * 0.5) : 0, y + 2, Math.round(len * 0.5), 1); }
    }
    // Pump Fake: a purple hush while the defense stands still.
    if (live && P.t < fx.pump && P.phase === "pocket") glowEdges("140,96,255", 0.3);
    // Eagle Eye: the lights go down on everyone but the receiver she will throw to.
    if (boost && boost.id === "read" && boost.mine && since < 1.5 && fx.read >= 0 && P.off[fx.read]) {
      const [sx, sy, s] = proj(...tv(P.off[fx.read])), k = Math.min(1, since * 6, (1.5 - since) * 4), r = s * 3.2;
      c.fillStyle = "rgba(4,8,20," + 0.62 * k + ")";
      c.beginPath(); c.rect(0, 0, LW, LH); c.ellipse(sx, sy - s * 1.4, r, r * 1.15, 0, 0, 7); c.fill("evenodd");
      c.fillStyle = "rgba(255,226,122," + 0.16 * k + ")"; c.beginPath(); c.moveTo(sx - r * 0.25, 0); c.lineTo(sx + r * 0.25, 0); c.lineTo(sx + r, sy); c.lineTo(sx - r, sy); c.fill();
    }
    // Their Eagle Eye: a red warning while your pass is in the air.
    if (live && fx.jump && P.phase === "air" && !flip) glowEdges("255,60,50", 0.3 + 0.12 * Math.sin(t * 18));
  }

  // The comic panel. The play stops for a moment (main.js sees `cutting`), the screen goes dark, a slanted
  // strip in the move's colours snaps open with speed lines racing through it, the player who is doing it
  // slides in close up, and the name of the move bangs onto a starburst.
  const CUT = 1.3, INK = "#0c1122";
  const THEME = {
    fire: { bg: "#d9330d", hi: "#ff8a1f", lo: "#a81f08", burst: "#ffe45c", text: "#d9330d" },
    pump: { bg: "#6a3fd0", hi: "#9a78f5", lo: "#4a2a9c", burst: "#ffe45c", text: "#5a2fc0" },
    turbo: { bg: "#e8a400", hi: "#ffe27a", lo: "#b87400", burst: "#ffffff", text: "#d96a00" },
    dash: { bg: "#0f9bd9", hi: "#6fd3ff", lo: "#0a6a9c", burst: "#ffffff", text: "#0b72b0" },
    freeze: { bg: "#49b4e6", hi: "#d9f5ff", lo: "#2687bd", burst: "#ffffff", text: "#1b6fb0" },
    read: { bg: "#17a05a", hi: "#62df9a", lo: "#0e6e3d", burst: "#ffe45c", text: "#0e7a42" },
  };
  // Fat comic lettering: the word in ink all round, then in colour on top.
  function fat(str, x, y, sc, col) {
    const o = Math.max(1, sc - 1);
    A.pixText(c, str, x + o + 1, y + o + 2, sc, INK);
    for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) A.pixText(c, str, x + dx * o, y + dy * o, sc, INK);
    A.pixText(c, str, x, y, sc, col);
  }
  function comic() {
    if (!cut) return;
    const u = t - cut.at;
    if (u >= CUT || u < 0) { boost = { id: cut.id, mine: cut.mine, at: t }; cut = null; if (!calm) { shaking.until = t + 0.4; shaking.secs = 0.4; shaking.amp = 4; } return; }
    const th = THEME[cut.id] || THEME.fire, dir = cut.mine ? 1 : -1, edge = cut.mine ? GOLD : "#ff4d43";
    const open = Math.min(1, u / 0.1), shut = Math.max(0, (u - (CUT - 0.14)) / 0.14), k = (1 - (1 - open) ** 3) * (1 - shut);
    c.fillStyle = "rgba(4,8,20," + 0.66 * Math.min(1, u / 0.08) * (1 - shut) + ")"; c.fillRect(0, 0, LW, LH);
    const bh = Math.max(84, Math.min(140, Math.round(LH * 0.38))), cy = Math.round(LH * 0.4), ang = -dir * Math.atan2(LW * 0.1, LW), h = bh * k;
    const yAt = (x, half) => cy + Math.tan(ang) * (x - CX) + half * (h / 2) / Math.cos(ang);
    // The strip, with speed lines and printing dots, tipped a little.
    c.save();
    c.translate(CX, cy); c.rotate(ang);
    c.beginPath(); c.rect(-LW, -h / 2, LW * 2, h); c.clip();
    c.fillStyle = th.bg; c.fillRect(-LW, -h / 2, LW * 2, h);
    for (let i = 0; i < 26; i++) {
      const len = 30 + hash(i, 1) * 110, y = (hash(i, 2) - 0.5) * bh, run = hash(i, 3) * LW * 2 + u * (500 + hash(i, 4) * 900), x = dir > 0 ? (run % (LW * 2 + len)) - LW - len : LW - (run % (LW * 2 + len));
      c.fillStyle = i % 3 === 0 ? th.lo : i % 3 === 1 ? th.hi : "rgba(255,255,255,.7)"; c.fillRect(Math.round(x), Math.round(y), Math.round(len), 1 + (i % 4 === 0) * 2 + (i % 5 === 0));
    }
    for (let gy = -bh / 2 + 3; gy < bh / 2; gy += 6) for (let n = 0; n < 9; n++) { const sz = 3 - Math.floor(n / 3), gx = -dir * (CX + 6 - n * 6) + ((Math.round(gy) / 6) & 1 ? 3 : 0); c.fillStyle = th.lo; c.fillRect(Math.round(gx), Math.round(gy), sz, sz); }
    c.restore();
    c.save();
    c.translate(CX, cy); c.rotate(ang);
    for (const s of [-1, 1]) { c.fillStyle = INK; c.fillRect(-LW, s * (h / 2) - 2, LW * 2, 4); c.fillStyle = edge; c.fillRect(-LW, s * (h / 2) + (s > 0 ? 2 : -5), LW * 2, 3); c.fillStyle = "#ffffff"; c.fillRect(-LW, s * (h / 2) - s * 3 - (s > 0 ? 0 : -1) - 1, LW * 2, 1); }
    c.restore();
    if (k < 0.6) { flashOver(u); return; }
    // Her face, close up. It may stick out over the top of the strip, but not under it.
    const face = A.portrait(cut.look), fs = Math.max(2, Math.round((bh * 1.08) / 48)), fw = 48 * fs;
    const slide = Math.min(1, Math.max(0, (u - 0.06) / 0.16)), back = 1 - (1 - slide) ** 3, drift = (u - 0.2) * 5;
    const fx0 = dir > 0 ? -fw + fw * 0.94 * back + drift : LW - fw * 0.94 * back - drift, fxc = fx0 + fw / 2, fy = yAt(fxc, 1) - fw + 2;
    c.save();
    c.beginPath(); c.moveTo(0, 0); c.lineTo(LW, 0); c.lineTo(LW, yAt(LW, 1) - 2); c.lineTo(0, yAt(0, 1) - 2); c.closePath(); c.clip();
    if (dir > 0) c.drawImage(face, Math.round(fx0), Math.round(fy), fw, fw);
    else { c.translate(Math.round(fx0) + fw, Math.round(fy)); c.scale(-1, 1); c.drawImage(face, 0, 0, fw, fw); }
    c.restore();
    // The starburst and the name of the move.
    const words = cut.words, longest = Math.max(...words.map((w) => A.textWidth(w))), room = LW * 0.44;
    const sc = Math.max(2, Math.min(4, Math.floor(room / longest), Math.floor((bh * 0.6) / (words.length * 9))));
    const pop = Math.min(1, Math.max(0, (u - 0.16) / 0.12)), over = pop < 1 ? pop * 1.25 : 1 + 0.25 * Math.max(0, 1 - (u - 0.28) / 0.1);
    const rx0 = Math.max(longest * sc * 0.66 + 6, LW * 0.2), bx = Math.round(dir > 0 ? LW - rx0 * 1.12 : rx0 * 1.12), by = Math.round(yAt(bx, 0)), rx = rx0 * over, ry = Math.max(words.length * 9 * sc * 0.85, bh * 0.4) * over;
    if (pop > 0) {
      const star = (dx, dy, fill, line) => {
        c.beginPath();
        for (let i = 0; i < 28; i++) { const a = (i / 28) * Math.PI * 2 + Math.sin(u * 3) * 0.05, r = i & 1 ? 0.74 + hash(i, 3) * 0.08 : 1 + hash(i, 5) * 0.22, px = bx + dx + Math.cos(a) * rx * r, py = by + dy + Math.sin(a) * ry * r; if (i) c.lineTo(px, py); else c.moveTo(px, py); }
        c.closePath(); c.fillStyle = fill; c.fill(); if (line) { c.strokeStyle = INK; c.lineWidth = 2.5; c.lineJoin = "miter"; c.stroke(); }
      };
      star(4, 5, "rgba(12,17,34,.55)", false); star(0, 0, th.burst, true);
    }
    if (pop >= 1) {
      const bump = u < 0.36 ? 1 : 0, s2 = sc + bump, lh = 9 * s2, jx = u < 0.5 ? Math.round((hash(Math.floor(u * 60)) - 0.5) * 3) : 0, jy = u < 0.5 ? Math.round((hash(Math.floor(u * 60), 2) - 0.5) * 3) : 0;
      words.forEach((w, i) => fat(w, bx + jx, Math.round(by - (words.length * lh) / 2 + i * lh + s2) + jy, s2, th.text));
      // The move's own picture, pinned to the corner of the burst.
      const ic = A.iconCanvas(cut.id), is = sc >= 3 ? 3 : 2;
      c.drawImage(ic, Math.round(bx + dir * rx * 0.74 - (14 * is) / 2), Math.round(by - ry * 0.92 - (14 * is) / 2 + Math.sin(u * 14) * 2), 14 * is, 14 * is);
      // Who is doing it.
      const tx = Math.round(Math.max(34, Math.min(LW - 34, fxc))), ty = Math.round(yAt(tx, 1) - 20);
      tagBox(cut.name, tx, ty, cut.mine ? GOLD : "#ff4d43", cut.mine ? NAVY : "#ffffff");
      // A few glints.
      for (let i = 0; i < 7; i++) { const on = Math.sin(u * 16 + i * 1.9) > 0.2; if (!on) continue; const a = hash(i, 11) * 6.3, gx = Math.round(bx + Math.cos(a) * rx * 1.18), gy = Math.round(by + Math.sin(a) * ry * 1.25); c.fillStyle = "#ffffff"; c.fillRect(gx - 3, gy, 7, 1); c.fillRect(gx, gy - 3, 1, 7); c.fillRect(gx - 1, gy - 1, 3, 3); }
    }
    flashOver(u);
  }
  // The team boost going off. The bar is full, and this is the one moment nobody should miss: the play
  // holds still for POP_HOLD seconds (main.js sees `cutting`), the screen flashes and dims, and TEAM BOOST!
  // bangs onto a green starburst in the middle of it with EVERYONE IS FASTER underneath. Then the play goes
  // on, faster, and the words shrink away to the top.
  const POP_HOLD = 0.55, POP = 1.5, DEEP_GREEN = "#0b6b2a";
  const held = (g) => !!pop && t - pop.at < POP_HOLD && g.mode === "live";
  function boostPop() {
    if (!pop) return;
    const u = t - pop.at;
    if (u >= POP || u < 0) { pop = null; return; }
    const hold = u < POP_HOLD, out = hold ? 0 : Math.min(1, (u - POP_HOLD) / 0.3);
    if (hold) { c.fillStyle = "rgba(4,8,20," + 0.5 * Math.min(1, u / 0.08) + ")"; c.fillRect(0, 0, LW, LH); }
    else if (out < 1) { c.fillStyle = "rgba(4,8,20," + 0.5 * (1 - out) + ")"; c.fillRect(0, 0, LW, LH); }
    const words = ["TEAM", "BOOST!"], longest = A.textWidth("BOOST!");
    // As big as fits above the buttons that lie over the bottom of the field.
    const room = LH - pad * dots;
    let big = Math.max(2, Math.min(5, Math.floor((LW * 0.62) / longest)));
    while (big > 2 && (9 * big * 1.25 + 6) * 2 + 40 > room * 0.92) big--;
    const sc = hold ? big : Math.max(1, Math.round(big - (big - 1) * out));
    const pulse = u < 0.12 ? (u / 0.12) * 1.2 : 1 + 0.2 * Math.max(0, 1 - (u - 0.12) / 0.1);
    const cy0 = Math.min(LH * 0.4, room * 0.44), cy1 = Math.max(26, LH * 0.13 + 8), bx = Math.round(CX), by = Math.round(cy0 + (cy1 - cy0) * out);
    if (out < 1) {
      const rx = (longest * big * 0.72 + 10) * pulse * (1 - out), ry = (9 * big * 1.25 + 6) * pulse * (1 - out);
      const burst = (dx, dy, fill, line) => {
        c.beginPath();
        for (let i = 0; i < 32; i++) { const a = (i / 32) * Math.PI * 2 + u * 0.7, r = i & 1 ? 0.76 + hash(i, 3) * 0.08 : 1 + hash(i, 5) * 0.24, px = bx + dx + Math.cos(a) * rx * r, py = by + dy + Math.sin(a) * ry * r; if (i) c.lineTo(px, py); else c.moveTo(px, py); }
        c.closePath(); c.fillStyle = fill; c.fill(); if (line) { c.strokeStyle = INK; c.lineWidth = 2.5; c.lineJoin = "miter"; c.stroke(); }
      };
      burst(4, 5, "rgba(12,17,34,.55)", false); burst(0, 0, LIME, true);
    }
    if (u > 0.1) {
      if (hold) {
        const lh = 9 * sc, jx = u < 0.4 ? Math.round((hash(Math.floor(u * 60)) - 0.5) * 3) : 0;
        words.forEach((w, i) => fat(w, bx + jx, Math.round(by - lh + i * lh + sc), sc, "#ffffff"));
        // As big as fits between the boost bar and the far edge, in whole screen pixels.
        const sub = "EVERYONE IS FASTER!", wide = LW - 2 * (34 * dots) - 16;
        let n = 2 * K; while (n > K && A.textWidth(sub, n / K) > wide) n--;
        const ssc = n / K, w = Math.round(A.textWidth(sub, ssc)) + 12, sy = Math.round(by + lh + 9 * big * 0.5 + 12);
        c.fillStyle = INK; c.fillRect(Math.round(bx - w / 2) - 2, sy - 6, w + 4, Math.round(7 * ssc) + 12);
        c.fillStyle = "#ffffff"; c.fillRect(Math.round(bx - w / 2), sy - 4, w, Math.round(7 * ssc) + 8);
        A.pixText(c, sub, bx, sy, ssc, DEEP_GREEN);
      } else {
        // On its way out: one line, on a green strip near the top, until it has gone.
        const str = "TEAM BOOST! EVERYONE IS FASTER", ssc = A.textWidth(str, 2) < LW - 20 ? 2 : 1, w = A.textWidth(str, ssc) + 16;
        c.globalAlpha = Math.min(1, (POP - u) / 0.25);
        c.fillStyle = INK; c.fillRect(Math.round(bx - w / 2) - 1, by - 5, w + 2, 7 * ssc + 10);
        c.fillStyle = LIME; c.fillRect(Math.round(bx - w / 2), by - 4, w, 7 * ssc + 8);
        A.pixText(c, str, bx, by, ssc, NAVY);
        c.globalAlpha = 1;
      }
    }
    if (!calm && u < 0.12) { c.fillStyle = "rgba(217,255,160," + 0.85 * (1 - u / 0.12) + ")"; c.fillRect(0, 0, LW, LH); }
  }
  function flashOver(u) { if (!calm && u < 0.1) { c.fillStyle = "rgba(255,255,255," + 0.9 * (1 - u / 0.1) + ")"; c.fillRect(0, 0, LW, LH); } }

  // ---- Words over the picture ----
  function tagBox(str, x, y, col, ink = NAVY) {
    const w = A.textWidth(str) + 6; x = Math.round(Math.max(w / 2 + 1, Math.min(LW - w / 2 - 1, x))); y = Math.round(y);
    c.fillStyle = NAVY; c.fillRect(x - w / 2 - 1, y - 1, w + 2, 13);
    c.fillStyle = col; c.fillRect(x - w / 2, y, w, 11);
    A.pixText(c, str, x, y + 2, 1, ink);
  }
  // A small gold star, drawn dot by dot.
  const STAR = ["0001000", "0001000", "1111111", "0111110", "0011100", "0110110", "0100010"];
  function star(x, y) {
    x = Math.round(x) - 3; y = Math.round(y);
    c.fillStyle = NAVY; c.fillRect(x - 1, y - 1, 9, 9);
    c.fillStyle = GOLD; STAR.forEach((row, j) => { for (let i = 0; i < 7; i++) if (row[i] === "1") c.fillRect(x + i, y + j, 1, 1); });
  }
  function labels(g, S) {
    const P = g.play, us = g.poss === "us", on = (sy) => sy > 14 && sy < LH - 6, DIM = "rgba(8,22,51,.75)";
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
        // The receiver you told your quarterback to throw to wears a gold star and the word TARGET: under
        // her name before the snap (the coach's reads are over the heads), over her head once the ball is live.
        const tgt = o.role === g.target, name = who.first.slice(0, 8);
        const mark = (x, y) => { tagBox("TARGET", x + 5, y, GOLD); star(x - A.textWidth("TARGET") / 2 - 3, y + 2 + (Math.sin(t * 6) > 0 ? 0 : -1)); };
        if (g.mode === "call") {
          const [nx, ny] = o.role === "C" ? [sx + s * 1.5 + A.textWidth(name) / 2 + 3, sy - s * 1.6] : [sx, sy + s * 0.55 + (o.role === "Y" ? 12 : 0)];
          tagBox(name, nx, ny, col);
          if (tgt) mark(nx - (o.role === "X" ? 10 : 0), ny + 13); // clear of the slot receiver's name beside her
        } else if (o.role !== "QB" && P.phase !== "run" && P.phase !== "done") {
          c.fillStyle = NAVY; c.fillRect(Math.round(sx) - 4, Math.round(head) - 9, 9, 6); c.fillStyle = col; for (let k = 0; k < 4; k++) c.fillRect(Math.round(sx) - 3 + k, Math.round(head) - 8 + k, 7 - k * 2, 1);
          if (tgt && P.phase === "pocket") mark(sx, head - 24);
        }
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
    // One line of help near the bottom, above the special move buttons.
    if (S.hint && S.tips && !(banner && t < banner.until) && !pop) { const w = A.textWidth(S.hint, sm) + 10, y = 22 + Math.round(topPad * dots); c.fillStyle = "rgba(8,22,51,.8)"; c.fillRect(Math.round((LW - w) / 2), y - 3, Math.round(w), Math.round(7 * sm) + 6); A.pixText(c, S.hint, LW / 2, y, sm, "#ffffff"); }
    // The small call-out for a special move, and the big banner for the result of the play.
    if (call && t < call.until && !pop) {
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
    if (pad !== padWant) { pad = snapCam || Math.abs(padWant - pad) < 0.5 ? padWant : pad + (padWant - pad) * Math.min(1, (dt || 0.016) * 7); place(); }
    if (snapCam) { cam.x = want.x; cam.y = want.y; parts.length = 0; ghosts.length = 0; }
    else { const k = Math.min(1, dt * (g.mode === "call" ? 4 : 6)); cam.x += (want.x - cam.x) * k; cam.y += (want.y - cam.y) * k; }
    c.setTransform(K, 0, 0, K, 0, 0);
    c.imageSmoothingEnabled = false;
    // A hard landing shakes the whole picture for a moment.
    ox = oy = 0;
    if (t < shaking.until) {
      const a = (shaking.amp * (shaking.until - t)) / shaking.secs;
      ox = Math.round((hash(Math.floor(t * 60), 1) - 0.5) * 2 * a); oy = Math.round((hash(Math.floor(t * 60), 2) - 0.5) * 2 * a);
      c.fillStyle = "#0a2412"; c.fillRect(0, 0, LW, LH);
      c.setTransform(K, 0, 0, K, ox * K, oy * K);
    }
    if (boost && t - boost.at > 3) boost = null;
    backdrop(); stands(g.mode === "live"); field(g); routes(g); players(g, S); effects(dt);
    c.setTransform(K, 0, 0, K, 0, 0);
    drama(g); labels(g, S); boostPop(); comic();
  }

  return {
    resize, draw, ground, screen, nearestOnScreen, burst, party,
    banner(text, sub = "", col = "#ffffff", secs = 1.4) { banner = { text, sub, col, at: t, until: t + secs }; },
    callOut(text, col = GOLD, secs = 1) { call = { text, col, at: t, until: t + secs }; },
    clear() { banner = null; call = null; boost = null; pop = null; },
    // The team boost has just gone off: see boostPop().
    teamBoost() { pop = { at: t }; call = null; if (!calm) { shaking.until = t + 0.35; shaking.secs = 0.35; shaking.amp = 4; } },
    // Start the comic panel for a special move: { id, mine, look, name, title }. It runs for CUT seconds.
    cutIn(o) { cut = { ...o, name: String(o.name || "").toUpperCase(), words: (String(o.title || "").toUpperCase() + "!").split(" "), at: t }; call = null; },
    get cutting() { return !!cut || (!!pop && t - pop.at < POP_HOLD); },
    // How much of the bottom of the field is under the buttons, in page pixels.
    setPad(px) { padWant = Math.max(0, px || 0); },
    // How much of the top right of the field is under the Target button, in page pixels: the line of help goes below it.
    setTop(px) { topPad = Math.max(0, px || 0); },
    shake(secs = 0.35, amp = 3) { if (calm) return; shaking.until = t + secs; shaking.secs = secs; shaking.amp = amp; },
    cheer(secs = 2.5) { cheer = t + secs; },
    get size() { return { LW, LH, K }; },
  };
}
