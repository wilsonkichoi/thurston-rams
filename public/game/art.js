// Rams Drive: the pixel art. Every picture is drawn here by code, pixel by pixel, when the game starts:
// the players (three views, a run cycle and a handful of poses), the crowd, the ball, the palms and a
// small pixel alphabet. There are no image files, and nothing here is copied from another game.
// A player's look (hair, skin tone) is picked by the person playing or shuffled for each game. It never
// comes from the roster.

export const SKINS = ["#f6d2b1", "#e6b088", "#c98d62", "#9d6a45", "#6f4831"];
export const HAIRS = ["#1b1513", "#3d281b", "#6d4528", "#a2522a", "#dcab4b", "#c9cbd2"];
export const HAIR_NAMES = ["Black", "Dark brown", "Brown", "Auburn", "Blonde", "Silver"];
export const STYLES = ["ponytail", "braid", "bun", "bob", "long", "puffs"];
export const STYLE_NAMES = ["Ponytail", "Braid", "Bun", "Bob", "Long", "Puffs"];
export const TEAMS = {
  rams: { jersey: "#2b63c9", trim: "#f2c81e", shorts: "#14306b", flag: "#ffd62e", sock: "#f4f6fb", shoe: "#e8ecf4" },
  vis: { jersey: "#f1f3f8", trim: "#c22a32", shorts: "#3a4152", flag: "#ff4d43", sock: "#c22a32", shoe: "#22262f" },
  ref: { jersey: "#f4f6fb", trim: "#15171d", shorts: "#15171d", flag: "", sock: "#15171d", shoe: "#15171d" },
};
const INK = [12, 17, 34];

// A darker or lighter version of a colour. k < 1 darkens.
export function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16), f = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
  return "#" + ((f(n >> 16) << 16) | (f((n >> 8) & 255) << 8) | f(n & 255)).toString(16).padStart(6, "0");
}
function canvas(w, h) { const cv = document.createElement("canvas"); cv.width = w; cv.height = h; return cv; }
// A one-pixel dark line around whatever is drawn, so it reads on grass of any colour.
function outline(cv) {
  const x = cv.getContext("2d"), w = cv.width, h = cv.height, img = x.getImageData(0, 0, w, h), a = img.data, src = new Uint8ClampedArray(a);
  const on = (px, py) => px >= 0 && py >= 0 && px < w && py < h && src[(py * w + px) * 4 + 3] > 0;
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const i = (py * w + px) * 4;
    if (src[i + 3] === 0 && (on(px - 1, py) || on(px + 1, py) || on(px, py - 1) || on(px, py + 1))) { a[i] = INK[0]; a[i + 1] = INK[1]; a[i + 2] = INK[2]; a[i + 3] = 255; }
  }
  x.putImageData(img, 0, 0);
  return cv;
}

// ---- The pixel alphabet: 5 wide, 7 tall ----
const GLYPHS = {
  A: "01110100011000111111100011000110001", B: "11110100011000111110100011000111110", C: "01110100011000010000100001000101110",
  D: "11110100011000110001100011000111110", E: "11111100001000011110100001000011111", F: "11111100001000011110100001000010000",
  G: "01110100011000010111100011000101111", H: "10001100011000111111100011000110001", I: "01110001000010000100001000010001110",
  J: "00111000100001000010000101001001100", K: "10001100101010011000101001001010001", L: "10000100001000010000100001000011111",
  M: "10001110111010110101100011000110001", N: "10001110011010110011100011000110001", O: "01110100011000110001100011000101110",
  P: "11110100011000111110100001000010000", Q: "01110100011000110001101011001001101", R: "11110100011000111110101001001010001",
  S: "01111100001000001110000010000111110", T: "11111001000010000100001000010000100", U: "10001100011000110001100011000101110",
  V: "10001100011000110001100010101000100", W: "10001100011000110101101011101110001", X: "10001100010101000100010101000110001",
  Y: "10001100010101000100001000010000100", Z: "11111000010001000100010001000011111",
  0: "01110100011001110101110011000101110", 1: "00100011000010000100001000010001110", 2: "01110100010000100010001000100011111",
  3: "11110000010000101110000010000111110", 4: "00010001100101010010111110001000010", 5: "11111100001111000001000011000101110",
  6: "00110010001000011110100011000101110", 7: "11111000010001000100010000100001000", 8: "01110100011000101110100011000101110",
  9: "01110100011000101111000010001001100", "!": "00100001000010000100001000000000100", "?": "01110100010000100010001000000000100",
  ".": "00000000000000000000000000110001100", ":": "00000011000110000000011000110000000", "-": "00000000000000011111000000000000000",
  "+": "00000001000010011111001000010000000", "'": "00100001000100000000000000000000000", "/": "00001000100001000100010000100010000",
  "·": "00000000000000000100000000000000000", ",": "00000000000000000000001100010001000", "%": "11001110010001000100010001001110011",
};
const plain = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
export const textWidth = (str, scale = 1) => Math.max(0, plain(str).length * 6 - 1) * scale;
// Draw text in the pixel alphabet. x is the left, middle or right of the line, by `align`. y is its top.
export function pixText(c, str, x, y, scale, color, align = "center", shadow = "") {
  const s = plain(str), w = textWidth(s, scale);
  let x0 = Math.round(align === "center" ? x - w / 2 : align === "right" ? x - w : x);
  y = Math.round(y);
  for (const pass of shadow ? [1, 0] : [0]) {
    c.fillStyle = pass ? shadow : color;
    let px = x0 + pass * scale;
    for (const ch of s) {
      const g = GLYPHS[ch];
      if (g) for (let i = 0; i < 35; i++) if (g[i] === "1") c.fillRect(px + (i % 5) * scale, y + pass * scale + Math.floor(i / 5) * scale, scale, scale);
      px += 6 * scale;
    }
  }
}
// Text as a small picture, to paint on the grass.
export function textTile(str, color) {
  const cv = canvas(Math.max(1, textWidth(str)), 7);
  pixText(cv.getContext("2d"), str, 0, 0, 1, color, "left");
  return cv;
}

// 3 by 5 digits for the number on a jersey.
const DIGITS = ["111101101101111", "010110010010111", "111001111100111", "111001111001111", "101101111001001", "111100111001111", "111100111101111", "111001010010010", "111101111101111", "111101111001111"];

// ---- Players ----
// The picture is 40 by 54 with the feet at (20, 50). She is 46 pixels tall and stands about 3 yards high on
// the field: bigger than life, like the players in any arcade sports game, so she can be seen on a phone.
export const SPR = { w: 40, h: 54, ax: 20, ay: 50, tall: 46 };
const cache = new Map();

// look: { team, skin, hair, style, n }. view: "back" | "front" | "side". pose: idle, set, run, qb, throw,
// catch, carry, pull, cheer. frame 0-3. lost: a flag is gone. Returns a canvas (cached).
export function player(look, view, pose, frame = 0, lost = false) {
  const side = view === "side" && (pose === "run" || pose === "idle" || pose === "carry" || pose === "set");
  const v = side ? "side" : view === "side" ? "back" : view;
  const key = [look.team, look.skin, look.hair, look.style, look.n, v, pose, frame, +lost].join("|");
  let cv = cache.get(key);
  if (!cv) {
    cv = canvas(SPR.w, SPR.h);
    const x = cv.getContext("2d");
    const R = (px, py, w, h, col) => { x.fillStyle = col; x.fillRect(Math.round(px), Math.round(py), w, h); };
    const limb = (pts, w, col) => {
      x.fillStyle = col;
      for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1], [bx, by] = pts[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay)));
        for (let k = 0; k <= n; k++) x.fillRect(Math.round(ax + ((bx - ax) * k) / n - w / 2), Math.round(ay + ((by - ay) * k) / n - w / 2), w, w);
      }
    };
    (side ? drawSide : drawFrontBack)(R, limb, look, v, pose, frame, lost);
    outline(cv);
    cache.set(key, cv);
  }
  return cv;
}

function colours(look) {
  const t = TEAMS[look.team] || TEAMS.rams, skin = SKINS[look.skin % SKINS.length], hair = HAIRS[look.hair % HAIRS.length];
  return { ...t, skin, skinD: shade(skin, 0.82), hair, hairD: shade(hair, 0.72), hairL: shade(hair, 1.25), jerseyD: shade(t.jersey, 0.8), shortsD: shade(t.shorts, 0.75), ball: "#8a5526", ballD: "#5f3716" };
}
function ball(R, x, y, C) { R(x + 1, y, 4, 4, C.ball); R(x, y + 1, 6, 2, C.ball); R(x + 1, y + 3, 4, 1, C.ballD); R(x + 2, y + 1, 2, 1, "#f4f6fb"); }

function drawFrontBack(R, limb, look, view, pose, f, lost) {
  const C = colours(look), back = view === "back", ref = look.team === "ref";
  const run = pose === "run" || pose === "carry" || (pose === "qb" && f > 0);
  const bob = run && (f & 1) ? -1 : 0, crouch = pose === "set" ? 2 : 0, jump = pose === "cheer" && (f & 1) ? -3 : 0, by = bob + crouch + jump;
  const lift = run ? [[5, 0], [1, 1], [0, 5], [1, 1]][f & 3] : [0, 0];

  // Legs, socks and shoes.
  for (const s of [0, 1]) {
    const hx = s ? 23 : 17, l = lift[s], foot = 48 - l + jump;
    R(hx - 2, 34 + by, 4, Math.max(2, foot - 37 - by), C.skin);
    R(hx + 1, 34 + by, 1, Math.max(2, foot - 37 - by), C.skinD);
    R(hx - 2, foot - 4, 4, 2, C.sock);
    R(hx - 2, foot - 2, 4, back && l > 2 ? 2 : 3, back && l > 2 ? shade(C.shoe, 0.6) : C.shoe);
    if (!back) R(hx - 2, foot, 4, 1, shade(C.shoe, 0.7));
  }
  // Flags: one hanging from each hip, swinging when she runs.
  if (C.flag) for (const s of [0, 1]) {
    if (lost && s === 1) continue;
    const fx = s ? 26 : 12, sway = run ? [1, 0, -1, 0][f & 3] * (s ? 1 : -1) : 0;
    R(fx, 31 + by, 2, 4, C.flag); R(fx + sway, 35 + by, 2, 5, C.flag); R(fx + sway + (s ? 1 : 0), 35 + by, 1, 5, shade(C.flag, 0.8));
  }
  // Shorts and belt.
  R(14, 30 + by, 12, 6, C.shorts); R(24, 31 + by, 2, 5, C.shortsD); R(19, 34 + by, 2, 2, C.shortsD);
  R(14, 30 + by, 12, 1, C.flag ? shade(C.flag, 0.85) : C.trim);
  // Jersey.
  R(14, 19 + by, 12, 11, C.jersey); R(13, 19 + by, 14, 4, C.jersey); R(24, 23 + by, 2, 7, C.jerseyD); R(14, 29 + by, 12, 1, C.jerseyD);
  if (ref) for (let sx = 14; sx < 26; sx += 3) R(sx, 19 + by, 1, 11, C.trim);
  else {
    R(13, 22 + by, 2, 1, C.trim); R(25, 22 + by, 2, 1, C.trim);
    if (back) {
      const s = look.n == null ? "" : String(look.n).slice(0, 2), w = s.length * 4 - 1;
      [...s].forEach((d, k) => { const g = DIGITS[+d]; if (g) for (let i = 0; i < 15; i++) if (g[i] === "1") R(20 - Math.floor(w / 2) + k * 4 + (i % 3), 24 + by + Math.floor(i / 3), 1, 1, C.trim); });
      if (!s) R(16, 25 + by, 8, 2, C.trim);
    } else { R(17, 19 + by, 6, 1, C.trim); R(18, 20 + by, 4, 1, C.skin); R(19, 21 + by, 2, 1, C.skin); R(17, 24 + by, 6, 1, C.trim); R(17, 26 + by, 6, 1, C.trim); }
  }
  // Arms: sleeve to the elbow, then skin.
  const sw = run ? [[0, 3], [1, 1], [3, 0], [1, 1]][f & 3] : [0, 0];
  let L = [11 + sw[0] * 0.3, 30 - sw[0] + by], Rr = [28 - sw[1] * 0.3, 30 - sw[1] + by], held = null;
  if (pose === "set") { L = [14, 32 + by]; Rr = [25, 32 + by]; }
  if (pose === "qb") { Rr = [29, 17 + by]; L = run ? L : [15, 27 + by]; held = [27, 11 + by]; }
  if (pose === "throw") { Rr = [29, 8 + by]; L = [11, 28 + by]; }
  if (pose === "catch") { L = [13, 7 + by]; Rr = [26, 7 + by]; }
  if (pose === "carry") { Rr = [25, 27 + by]; held = [24, 25 + by]; }
  if (pose === "pull") { Rr = [29, 8 + by]; }
  if (pose === "cheer") { L = [9, 8 + by]; Rr = [30, 8 + by]; }
  for (const [sx, hand] of [[13, L], [26, Rr]]) {
    const el = [(sx + hand[0]) / 2 + (sx < 20 ? -1.5 : 1.5), (22 + by + hand[1]) / 2 + (hand[1] < 20 ? 3 : 0)];
    limb([[sx, 21 + by], el], 3, C.jersey); limb([el, hand], 3, C.skin); R(hand[0] - 1, hand[1] - 1, 3, 3, C.skinD);
  }
  if (pose === "pull") { R(29, by, 2, 8, look.flagHeld || "#ff4d43"); R(30, by, 1, 8, shade(look.flagHeld || "#ff4d43", 0.8)); }
  // Neck and head.
  R(18, 17 + by, 4, 2, C.skinD);
  const head = (col, y0 = 6, y1 = 17) => { for (let y = y0; y <= y1; y++) { const inset = y === 6 || y === 17 ? 2 : y === 7 || y === 16 ? 1 : 0; R(14 + inset, y + by, 12 - inset * 2, 1, col); } };
  head(back || ref && back ? C.hair : C.skin);
  R(13, 11 + by, 1, 3, C.skin); R(26, 11 + by, 1, 3, C.skin);
  const st = STYLES[look.style % STYLES.length], sway = run ? [-1, 0, 1, 0][f & 3] : 0;
  if (ref) { head("#15171d", 6, 9); R(13, 9 + by, 14, 1, "#15171d"); if (!back) { R(17, 12 + by, 2, 2, "#1a1a22"); R(21, 12 + by, 2, 2, "#1a1a22"); } else head(C.hair, 10, 15); }
  else if (back) {
    R(16, 6 + by, 6, 1, C.hairL); R(15, 7 + by, 3, 1, C.hairL); R(23, 9 + by, 2, 7, C.hairD);
    if (st === "ponytail") { R(18, 8 + by, 4, 2, C.trim); limb([[20, 10 + by], [20 + sway, 15 + by], [20 + sway * 2, 20 + by]], 4, C.hair); R(21 + sway * 2, 15 + by, 1, 7, C.hairD); }
    if (st === "braid") { limb([[20, 10 + by], [20 + sway, 21 + by]], 3, C.hair); for (let y = 12; y < 22; y += 3) R(19 + Math.round((sway * (y - 10)) / 11), y + by, 3, 1, C.hairD); R(19 + sway, 21 + by, 3, 2, C.trim); }
    if (st === "bun") { R(17, 1 + by, 6, 5, C.hair); R(18, 0 + by, 4, 1, C.hair); R(21, 2 + by, 2, 3, C.hairD); R(17, 5 + by, 6, 1, C.trim); }
    if (st === "bob") { R(13, 9 + by, 14, 10, C.hair); R(24, 10 + by, 3, 9, C.hairD); R(14, 19 + by, 12, 1, C.hair); }
    if (st === "long") { R(13, 9 + by, 14, 12, C.hair); R(14, 21 + by, 12, 1, C.hair); R(24, 10 + by, 3, 11, C.hairD); R(17, 12 + by, 1, 9, C.hairD); }
    if (st === "puffs") { for (const px of [9, 25]) { R(px, 3 + by, 6, 7, C.hair); R(px + 1, 2 + by, 4, 1, C.hair); R(px + 4, 5 + by, 2, 4, C.hairD); } R(14, 8 + by, 12, 1, C.trim); }
  } else {
    // Face.
    head(C.hair, 6, 8); R(14, 9 + by, 12, 1, C.hair); R(14, 10 + by, 2, 2, C.hair); R(24, 10 + by, 2, 2, C.hair); R(16, 6 + by, 6, 1, C.hairL);
    R(17, 12 + by, 2, 2, "#1a1a22"); R(21, 12 + by, 2, 2, "#1a1a22"); R(17, 12 + by, 1, 1, "#ffffff"); R(21, 12 + by, 1, 1, "#ffffff");
    R(19, 15 + by, 2, 1, shade(C.skin, 0.68)); R(15, 14 + by, 1, 1, shade(C.skin, 0.9)); R(24, 14 + by, 1, 1, shade(C.skin, 0.9));
    if (st === "ponytail") { R(26, 7 + by, 2, 3, C.hair); R(27 + (sway > 0 ? 1 : 0), 10 + by, 2, 7, C.hair); R(14, 8 + by, 12, 1, C.trim); }
    if (st === "braid") { R(24, 12 + by, 2, 12, C.hair); for (let y = 13; y < 24; y += 3) R(24, y + by, 2, 1, C.hairD); R(24, 24 + by, 2, 1, C.trim); }
    if (st === "bun") { R(17, 2 + by, 6, 4, C.hair); R(18, 1 + by, 4, 1, C.hair); R(21, 3 + by, 2, 2, C.hairD); }
    if (st === "bob") { R(13, 8 + by, 2, 11, C.hair); R(25, 8 + by, 2, 11, C.hair); }
    if (st === "long") { R(13, 8 + by, 2, 15, C.hair); R(25, 8 + by, 2, 15, C.hair); R(26, 12 + by, 1, 10, C.hairD); }
    if (st === "puffs") { for (const px of [9, 25]) { R(px, 3 + by, 6, 7, C.hair); R(px + 1, 2 + by, 4, 1, C.hair); R(px + 4, 5 + by, 2, 4, C.hairD); } R(14, 8 + by, 12, 1, C.trim); }
  }
  if (held) ball(R, held[0], held[1], C);
}

// Facing right. The page flips the picture for a player facing left.
function drawSide(R, limb, look, view, pose, f, lost) {
  const C = colours(look), ref = look.team === "ref", run = pose === "run" || pose === "carry";
  const by = (run && (f & 1) ? -1 : 0) + (pose === "set" ? 2 : 0), lean = run ? 1 : 0;
  const LEGS = [[[23, 40], [25, 47]], [[21, 41], [20, 48]], [[17, 41], [13, 45]], [[22, 39], [19, 44]]];
  const leg = (k, far) => {
    const [knee, foot] = run ? LEGS[k & 3] : [[20, 41], [far ? 19 : 21, 48]];
    limb([[20, 34 + by], knee, [foot[0], foot[1] - 3]], 4, far ? C.skinD : C.skin);
    R(foot[0] - 2, foot[1] - 4, 4, 2, far ? shade(C.sock, 0.8) : C.sock);
    R(foot[0] - 2, foot[1] - 2, 6, 3, far ? shade(C.shoe, 0.75) : C.shoe);
  };
  const ARMS = [[13, 28], [18, 30], [27, 26], [22, 29]];
  const arm = (k, far) => {
    let hand = run ? ARMS[k & 3] : [20, 31];
    if (pose === "set") hand = [24, 31];
    if (pose === "carry" && !far) hand = [24, 27];
    hand = [hand[0], hand[1] + by];
    const el = [(20 + hand[0]) / 2 - 1, (22 + by + hand[1]) / 2 + 2];
    limb([[20 + lean, 22 + by], el], 3, far ? C.jerseyD : C.jersey); limb([el, hand], 3, far ? C.skinD : C.skin); if (!far) R(Math.round(el[0]) - 2, Math.round(el[1]) - 2, 4, 1, C.trim);
  };
  leg(f + 2, true); arm(f, true);
  leg(f, false);
  // Flag trailing behind her.
  if (C.flag && !lost) { if (run) limb([[16, 31 + by], [12, 35 + by + (f & 1)], [10, 37 + by]], 2, C.flag); else { R(15, 31 + by, 2, 8, C.flag); R(16, 31 + by, 1, 8, shade(C.flag, 0.8)); } }
  R(16, 30 + by, 8, 6, C.shorts); R(16, 35 + by, 8, 1, C.shortsD); R(16, 30 + by, 8, 1, C.flag ? shade(C.flag, 0.85) : C.trim);
  R(16 + lean, 19 + by, 8, 11, C.jersey); R(16 + lean, 28 + by, 8, 2, C.jerseyD);
  if (ref) for (let sx = 16; sx < 24; sx += 3) R(sx + lean, 19 + by, 1, 11, C.trim);
  arm(f + 2, false);
  if (pose === "carry") ball(R, 23, 25 + by, C);
  // Head.
  const hx = lean;
  R(19 + hx, 17 + by, 3, 2, C.skinD);
  for (let y = 6; y <= 17; y++) { const inset = y === 6 || y === 17 ? 2 : y === 7 || y === 16 ? 1 : 0; R(15 + inset + hx, y + by, 11 - inset * 2, 1, C.skin); }
  R(26 + hx, 13 + by, 1, 1, C.skin); R(23 + hx, 12 + by, 1, 2, "#1a1a22"); R(23 + hx, 15 + by, 2, 1, shade(C.skin, 0.68));
  const st = STYLES[look.style % STYLES.length], sway = run ? [0, 1, 0, -1][f & 3] : 2;
  if (ref) { R(16 + hx, 6 + by, 9, 4, "#15171d"); R(15 + hx, 9 + by, 13, 1, "#15171d"); R(15 + hx, 10 + by, 4, 6, C.hair); return; }
  R(17 + hx, 6 + by, 7, 1, C.hair); R(16 + hx, 7 + by, 9, 1, C.hair); R(15 + hx, 8 + by, 10, 2, C.hair); R(15 + hx, 10 + by, 5, 6, C.hair); R(16 + hx, 16 + by, 3, 1, C.hair);
  R(18 + hx, 6 + by, 4, 1, C.hairL); R(15 + hx, 12 + by, 1, 4, C.hairD);
  if (st === "ponytail") { R(14 + hx, 9 + by, 2, 2, C.trim); limb([[13, 10 + by], [9, 13 + by + sway], [7, 18 + by + sway]], 3, C.hair); }
  if (st === "braid") { limb([[14, 11 + by], [11, 18 + by + sway], [10, 25 + by + sway]], 3, C.hair); R(9, 25 + by + sway, 3, 2, C.trim); }
  if (st === "bun") { R(12 + hx, 4 + by, 6, 5, C.hair); R(13 + hx, 3 + by, 4, 1, C.hair); R(12 + hx, 7 + by, 3, 2, C.hairD); }
  if (st === "bob") { R(14 + hx, 9 + by, 6, 10, C.hair); R(14 + hx, 15 + by, 2, 4, C.hairD); }
  if (st === "long") { R(13 + hx, 9 + by, 7, 14, C.hair); R(13 + hx, 14 + by, 2, 9, C.hairD); }
  if (st === "puffs") { R(11 + hx, 4 + by, 7, 7, C.hair); R(12 + hx, 3 + by, 5, 1, C.hair); R(11 + hx, 8 + by, 3, 3, C.hairD); R(17 + hx, 8 + by, 8, 1, C.trim); }
}

// ---- The crowd: small people in the stands, two frames (arms down, arms up) ----
// "home" wears the Rams' blue and gold, "away" the Visitors' white and red.
const SHIRTS = {
  home: ["#2b63c9", "#2b63c9", "#2b63c9", "#f2c81e", "#f2c81e", "#e9edf5", "#1d3f86", "#9aa3b5"],
  away: ["#e9edf5", "#e9edf5", "#c22a32", "#c22a32", "#3a4152", "#9aa3b5", "#7d2429"],
};
const crowds = {};
export function crowd(kind = "home") {
  if (crowds[kind]) return crowds[kind];
  const crowdSet = (crowds[kind] = []), shirts = SHIRTS[kind];
  for (let n = 0; n < 24; n++) {
    const skin = SKINS[(n * 3) % 5], hair = HAIRS[(n * 5 + 1) % 6], shirt = shirts[(n * 7) % shirts.length], pair = [];
    for (const up of [0, 1]) {
      const cv = canvas(12, 16), x = cv.getContext("2d"), R = (px, py, w, h, col) => { x.fillStyle = col; x.fillRect(px, py, w, h); }, y = up ? 0 : 1;
      R(3, 8 + y, 6, 7, shirt); R(7, 9 + y, 2, 6, shade(shirt, 0.8));
      if (up) { R(1, 3, 2, 6, shirt); R(9, 3, 2, 6, shirt); R(1, 1, 2, 2, skin); R(9, 1, 2, 2, skin); } else { R(1, 9, 2, 5, shirt); R(9, 9, 2, 5, shirt); }
      R(4, 3 + y, 4, 5, skin); R(3, 2 + y, 6, 2, hair); if (n % 3 === 0) R(3, 4 + y, 1, 4, hair); if (n % 3 === 0) R(8, 4 + y, 1, 4, hair);
      if (n % 7 === 3) R(3, 1 + y, 6, 2, shirt);
      pair.push(outline(cv));
    }
    crowdSet.push(pair);
  }
  return crowdSet;
}

// ---- Things ----
let things = null;
export function props() {
  if (things) return things;
  const mk = (w, h, fn) => { const cv = canvas(w, h), x = cv.getContext("2d"); fn((px, py, pw, ph, col) => { x.fillStyle = col; x.fillRect(px, py, pw, ph); }); return outline(cv); };
  things = {
    ball: [0, 1].map((k) => mk(9, 7, (R) => { R(2, 1, 5, 5, "#8a5526"); R(1, 2, 7, 3, "#8a5526"); R(2, 5, 5, 1, "#5f3716"); if (k) { R(3, 3, 3, 1, "#f4f6fb"); R(4, 2, 1, 3, "#f4f6fb"); } else R(2, 3, 5, 1, "#f4f6fb"); })),
    fireball: [0, 1].map((k) => mk(11, 9, (R) => { R(2, 1, 7, 7, "#ff9b2f"); R(1, 2, 9, 5, "#ff9b2f"); R(3, 2, 5, 5, "#ffd23f"); R(4, 3, 3, 3, "#fff6c2"); if (k) R(0, 4, 1, 1, "#ff5a1f"); })),
    cone: mk(9, 12, (R) => { R(4, 1, 1, 2, "#ff7a1a"); R(3, 3, 3, 3, "#ff7a1a"); R(2, 6, 5, 3, "#ff7a1a"); R(3, 5, 3, 1, "#ffffff"); R(1, 9, 7, 2, "#e2620a"); R(5, 3, 1, 6, "#d95a08"); }),
    palm: mk(34, 56, (R) => {
      for (let y = 20; y < 55; y++) R(16 + Math.round(Math.sin(y / 9) * 1.5), y, 3, 1, y % 4 < 2 ? "#7a5a3a" : "#684b2f");
      const leaf = (dx, dy, n, col) => { for (let k = 0; k < n; k++) R(17 + Math.round(dx * k), 19 + Math.round(dy * k + k * k * 0.09), 3, 2, col); };
      leaf(-1.3, -0.9, 12, "#2f7d3c"); leaf(1.3, -0.9, 12, "#2f7d3c"); leaf(-1.4, -0.2, 11, "#3c9a4b"); leaf(1.4, -0.2, 11, "#3c9a4b");
      leaf(-0.7, -1.3, 10, "#3c9a4b"); leaf(0.7, -1.3, 10, "#2f7d3c"); leaf(-1.1, 0.5, 9, "#2a6f35"); leaf(1.1, 0.5, 9, "#2a6f35"); R(15, 17, 6, 5, "#2a6f35");
    }),
    bench: mk(10, 30, (R) => { R(1, 1, 8, 28, "#9a6b3f"); R(7, 1, 2, 28, "#7b5330"); for (let y = 6; y < 28; y += 7) R(1, y, 8, 1, "#7b5330"); }),
  };
  return things;
}

// ---- A close-up of a player's face, for the comic panel when a special move goes off ----
export function portrait(look) {
  const key = ["face", look.team, look.skin, look.hair, look.style].join("|");
  let cv = cache.get(key);
  if (cv) return cv;
  cv = canvas(48, 48);
  const x = cv.getContext("2d"), R = (px, py, w, h, col) => { x.fillStyle = col; x.fillRect(Math.round(px), Math.round(py), w, h); };
  const C = colours(look), st = STYLES[look.style % STYLES.length];
  const oval = (cx, cy, rx, ry, y0, y1, col) => { for (let y = y0; y <= y1; y++) { const d = (y - cy) / ry, w = Math.round(rx * Math.sqrt(Math.max(0, 1 - d * d))); if (w) R(cx - w, y, w * 2, 1, col); } };
  // Hair that hangs behind the head.
  if (st === "long") { R(8, 12, 32, 34, C.hair); R(36, 14, 4, 32, C.hairD); }
  if (st === "bob") { R(8, 12, 32, 22, C.hair); R(36, 14, 4, 20, C.hairD); }
  if (st === "ponytail") { R(35, 7, 8, 6, C.hair); R(38, 11, 8, 20, C.hair); R(43, 13, 3, 16, C.hairD); }
  if (st === "braid") { R(35, 20, 6, 24, C.hair); for (let y = 22; y < 44; y += 5) R(35, y, 6, 2, C.hairD); }
  if (st === "bun") { R(18, 0, 12, 8, C.hair); R(26, 2, 3, 5, C.hairD); }
  if (st === "puffs") for (const px of [1, 35]) { R(px, 2, 12, 12, C.hair); R(px + 1, 1, 10, 1, C.hair); R(px + 8, 5, 3, 7, C.hairD); }
  // Shoulders, collar, neck.
  R(6, 41, 36, 7, C.jersey); R(10, 39, 28, 2, C.jersey); R(34, 42, 8, 6, C.jerseyD);
  R(18, 39, 12, 2, C.trim); R(21, 41, 6, 1, C.trim);
  R(20, 33, 8, 7, C.skinD);
  // Face.
  oval(24, 21, 12, 14.5, 7, 35, C.skin);
  for (let y = 14; y <= 33; y++) { const d = (y - 21) / 14.5, w = Math.round(12 * Math.sqrt(Math.max(0, 1 - d * d))); R(24 + w - 2, y, 2, 1, C.skinD); }
  R(11, 19, 2, 5, C.skin); R(35, 19, 2, 5, C.skinD);
  // Hair on top, with a fringe.
  oval(24, 14, 13.5, 10, 4, 13, C.hair);
  R(11, 13, 4, 6, C.hair); R(33, 13, 4, 6, C.hairD); R(15, 13, 6, 2, C.hair); R(29, 13, 4, 2, C.hair);
  R(17, 6, 9, 1, C.hairL); R(14, 8, 3, 1, C.hairL);
  if (st === "ponytail" || st === "puffs") R(11, 11, 26, 2, C.trim);
  if (st === "bob" || st === "long") { R(9, 13, 4, st === "bob" ? 19 : 31, C.hair); R(35, 13, 4, st === "bob" ? 19 : 31, C.hairD); }
  // Brows set low, eyes wide, mouth open: she means it.
  R(14, 16, 3, 2, C.hairD); R(17, 17, 4, 2, C.hairD); R(31, 16, 3, 2, C.hairD); R(27, 17, 4, 2, C.hairD);
  for (const ex of [15, 27]) { R(ex, 20, 6, 5, "#ffffff"); R(ex + 2, 20, 3, 5, "#2a1a12"); R(ex + 2, 20, 1, 2, "#ffffff"); R(ex, 19, 6, 1, "#1a1a22"); }
  R(23, 26, 2, 2, C.skinD);
  R(20, 29, 8, 4, "#7a1d1d"); R(20, 29, 8, 1, "#ffffff"); R(22, 32, 4, 1, "#d9605a");
  cache.set(key, outline(cv));
  return cv;
}

// ---- Small pictures for the special move buttons ----
const ICONS = {
  fire: [".....r......", "....rr......", "....ror..r..", "...rooor.rr.", "..rooyoorro.", "..royyyooor.", ".rooywyyoor.", ".royywwyyor.", ".royywwyyor.", "..royyyyor..", "...rooyor...", "....rrrr...."],
  pump: ["........ggg.", ".......g..g.", "..bbbb....g.", ".bbbbbb..g..", "bbwbbwbb.g..", "bbwwwwbb....", "bbwbbwbb.g..", ".bbbbbb.....", "..bbbb......", "............", "............", "............"],
  turbo: [".......yyy..", "......yyy...", ".....yyy....", "....yyy.....", "...yyyyyyy..", "..yyyyyyy...", ".....yyy....", "....yyy.....", "...yyy......", "..yyo.......", "..yo........", "..o........."],
  dash: ["............", "ww....rrrrrr", "......rrrrrr", "www...rrrrrr", "......rrrrrr", "ww....rrrr..", "......rr....", "www...k.....", "......k.....", "ww....k.....", "......k.....", "............"],
  freeze: [".....ww.....", "..w..ww..w..", "...w.ww.w...", "....wwww....", ".w...ww...w.", "wwwwwwwwwwww", "wwwwwwwwwwww", ".w...ww...w.", "....wwww....", "...w.ww.w...", "..w..ww..w..", ".....ww....."],
  read: ["............", "............", "...wwwwww...", "..wwggggww..", ".wwggkkggww.", "wwwggkkggwww", "wwwggkkggwww", ".wwggkkggww.", "..wwggggww..", "...wwwwww...", "............", "............"],
};
const ICON_PAL = { r: "#e2390f", o: "#ff7a1a", y: "#ffd23f", w: "#ffffff", b: "#8a5526", g: "#f2c81e", k: "#1a1a22" };
const iconCvs = {}, iconUrls = {};
// The picture as a small canvas (14 by 14), to draw on the field.
export function iconCanvas(id) {
  if (iconCvs[id]) return iconCvs[id];
  const rows = ICONS[id] || ICONS.fire, cv = canvas(14, 14), x = cv.getContext("2d");
  rows.forEach((row, y) => [...row].forEach((ch, px) => { if (ch !== ".") { x.fillStyle = id === "read" && ch === "g" ? "#1fbf6b" : ICON_PAL[ch]; x.fillRect(px + 1, y + 1, 1, 1); } }));
  return (iconCvs[id] = outline(cv));
}
// The same picture as a data address, to put in an <img> on a button.
export const icon = (id) => iconUrls[id] || (iconUrls[id] = iconCanvas(id).toDataURL());
