// Rams Drive: the rules and the play simulation. No page code in here, so the tests can run it.
//
// Everything is in yards. The offense always drives toward +y, whichever team has the ball:
//   y 0-10 its own end zone, 10 its goal line, 35 midfield, 60 the goal line to reach, 60-70 end zone.
//   x 0-30 sideline to sideline.
// The field and the rules are NFL FLAG 5 on 5 as the league plays it (see src/rules.js):
// 30 by 70 yards with two 10-yard end zones, start on your own 5, four downs to cross midfield,
// then three plays to score, rushers start 7 yards back, 7 seconds to throw.
//
// Players have abilities (speed, arm, hands, defense), but nobody on the roster is rated: the abilities
// are dealt at random for each game (dealAbilities), they always add up to the same total, and they are
// never stored. The Visitors are all the same: average on Normal, a little worse on Easy, a little better
// on Hard (see LEVELS).

export const FIELD = { W: 30, L: 70, OWN_GOAL: 10, MID: 35, GOAL: 60, START: 15 };
export const RULES = { RUSH: 7, CLOCK: 7, NO_RUN: 5, DRIVES: 3 };
export const STEP = 1 / 60;

const MINX = 1.5, MAXX = FIELD.W - 1.5, MAXY = FIELD.L - 1.5;
// Speeds in yards a second.
const V = { recv: 6, carry: 5.7, ball: 19, pedal: 4.2, qb: 3.4, scramble: 3.9, human: 6.4 };
// How good the defense is. "cpu" defends against you; "mates" are your teammates when you play defense
// (a little slower on purpose, so your own defender decides the play).
const DEF = {
  cpu: { cover: 5.6, pursue: 6.05, rush: 4.1, react: 0.36, deep: 6.1 },
  mates: { cover: 5.4, pursue: 5.6, rush: 3.8, react: 0.42, deep: 5.7 },
};
const ACCEL = 22;
const PULL = 0.95; // how close a defender has to be to pull a flag
// How far an average arm can throw, in yards. Each point of Arm adds or takes 3. A Fire Pass flies a third
// further, and that is the longest ball in the game: nobody throws the length of the field.
const MAX_THROW = 24, ARM_REACH = 3, FIRE_REACH = 4 / 3;

// ---- Team plan ----
// One tap sets the whole team, and there is one plan for offense and one for defense.
// On offense it gives all four receivers their routes (you can still change any one of them afterwards)
// and tells Auto QB how picky to be: open is how much space a receiver needs before she throws, deep is
// how much she likes the deeper one, and risk is the least space she will throw into when she is out of
// time (with less than that she throws the ball away: a down is gone, but it can't be intercepted). On defense it is where your teammates line up on their receivers.
export const STYLES = {
  safe: { name: "Safe", o: "Short, sure passes. Almost always caught and hard to intercept, but the gains are small.", d: "Your teammates back off, so nobody gets behind them. Short passes are open.",
    routes: { C: "out", X: "drag", Y: "slant", Z: "hitch" }, open: 3.2, deep: 0, risk: 2 },
  balanced: { name: "Balanced", o: "A mix of short and deep.", d: "Your teammates mix it up: some up close, some backed off.",
    routes: { C: "drag", X: "slant", Y: "out", Z: "go" }, open: 2.8, deep: 0.12, risk: 0 },
  bold: { name: "Bold", o: "Everybody goes deep. Big gains, but more passes are knocked down or intercepted.", d: "Your teammates play up close to take away the short pass. A fast receiver can get behind them.",
    routes: { C: "go", X: "go", Y: "post", Z: "corner" }, open: 2.3, deep: 0.3, risk: 0 },
};
export const STYLE_IDS = Object.keys(STYLES);
// The receiver you picked as your target gets the ball when she has this many yards of space around her
// or more. That is less than Auto QB asks for, but your quarterback will not throw it into a defender's hands.
export const TUNE = { target: 1.8 };

// ---- Boost ----
// Your own player goes to the right place by herself: your quarterback throws, your runner runs and
// dodges, your defender covers or chases. What you do is tap the field, again and again, while the ball is
// live. Every tap fills the team's boost bar, and that is all a tap does: until the bar is full everybody
// plays at her normal speed. The tap that fills it sets off the team boost, for everyone on your team at
// once and for `secs` seconds:
//   on offense your receivers run their routes `team` times faster, and so does whoever has the ball;
//   on defense every one of your defenders is `team` times faster, reaches further for a flag (reach) and
//   gets a hand on more passes (hands, in yards).
// Then the bar starts again from empty. How many taps fill it depends on the level (LEVELS).
export const HUSTLE = { secs: 4, team: 1.3, reach: 0.3, hands: 0.5 };

// ---- Levels ----
// Easy, Normal or Hard, picked on the start screen. them: the abilities of every Visitor (3 is average, and
// the Visitors are all alike). taps: how many taps fill your boost bar. moves: how keen the Visitors are to
// use their special moves (1 is as on Normal). The practice is always played on Normal.
export const LEVELS = {
  easy: { name: "Easy", what: "The Visitors are a step slower and drop more passes, and your boost bar fills quickly.", them: { speed: 2.6, arm: 2.5, hands: 2.5, def: 2.5 }, taps: 18, moves: 0.5 },
  normal: { name: "Normal", what: "An even game. Read the defense and keep tapping.", them: { speed: 3, arm: 3, hands: 3, def: 3 }, taps: 24, moves: 1 },
  hard: { name: "Hard", what: "The Visitors are quicker, cover tighter and use their special moves more. Your boost bar takes longer to fill.", them: { speed: 4, arm: 4, hands: 4, def: 4 }, taps: 32, moves: 1.5 },
};
export const LEVEL_IDS = Object.keys(LEVELS);

// ---- Special moves ----
// Video-game extras on top of the real rules. Each team gets each move once a game.
// side "o": for the team with the ball. side "d": for the defense.
// They are meant to feel like superpowers: each one changes the play, not just nudges it.
export const SPECIALS = {
  fire: { name: "Fire Pass", side: "o", when: "Before the throw: tap it, then throw",
    what: "A flaming rocket of a pass. Nobody can intercept it or knock it down, it flies a third further than a normal throw, and the blast knocks the defenders near the catch off their feet." },
  pump: { name: "Pump Fake", side: "o", when: "After the snap, before the throw",
    what: "Fake the throw. Every defender bites, the rusher too, and stands still for 2 seconds." },
  turbo: { name: "Turbo", side: "o", when: "After the catch",
    what: "3 seconds of super speed, and nobody can pull her flag: defenders who reach her bounce off and fall down." },
  dash: { name: "Flag Dash", side: "d", when: "Any time during the play",
    what: "Your defender rockets toward your finger at more than double speed and reaches much further for the flag." },
  freeze: { name: "Freeze", side: "d", when: "After the snap, before the throw",
    what: "Their receivers are frozen solid for 2 seconds while your defense keeps moving." },
  read: { name: "Eagle Eye", side: "d", when: "Before the throw",
    what: "See who the quarterback will throw to, and your whole defense jumps the pass the moment she throws." },
};
export const SPECIAL_IDS = Object.keys(SPECIALS);
const charges = () => Object.fromEntries(SPECIAL_IDS.map((id) => [id, 1]));
const FX = { pump: 2.0, turbo: 3.0, dash: 1.5, freeze: 2.0, stun: 1.2, blast: 4 }; // how long each lasts, in seconds
// stun: how long a defender stays down after bouncing off a Turbo runner or a Fire Pass; blast: that pass's reach in yards.
const BOOST = { turbo: 1.9, dash: 2.4, dashReach: 2.5, jump: 1.6 }; // how much faster, or further, a move makes you

// Small seeded random number generator, so a game can be replayed in the tests.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- Routes ----
// stem: yards straight up the field first. dir: [sideways, upfield] after the cut, where sideways +1 is
// toward the outside (the receiver's own sideline) and -1 toward the middle. back: stop and come back.
export const ROUTES = {
  hitch: { name: "Hitch", stem: 6, back: 1, how: "Run 6 yards, stop, and turn back to the quarterback.", when: "Her defender is backed off." },
  slant: { name: "Slant", stem: 2, dir: [-1, 0.7], how: "Two yards up, then cut inside at an angle.", when: "Her defender is outside her or backed off." },
  out: { name: "Out", stem: 5, dir: [1, 0], how: "Five yards up, then cut straight to the sideline.", when: "Her defender is inside her." },
  in: { name: "In", stem: 7, dir: [-1, 0], how: "Seven yards up, then cut straight across the middle.", when: "Her defender is outside her." },
  post: { name: "Post", stem: 8, dir: [-0.7, 1], how: "Eight yards up, then angle deep toward the middle.", when: "Her defender is up close and nobody is deep." },
  corner: { name: "Corner", stem: 8, dir: [0.7, 1], how: "Eight yards up, then angle deep toward the corner.", when: "Her defender is up close and inside her." },
  go: { name: "Go", stem: 0, dir: [0, 1], how: "Straight up the field as fast as she can.", when: "Her defender is up close." },
  drag: { name: "Drag", stem: 2, dir: [-1, 0], how: "Two yards up, then run flat across the field.", when: "The middle is empty. A safe short gain." },
};
export const ROUTE_IDS = Object.keys(ROUTES);
// The center snaps the ball first, so she runs the shorter ones.
export const CENTER_ROUTES = ["hitch", "drag", "out", "go"];
export const RECEIVERS = ["C", "X", "Y", "Z"];
// Where the five line up: [x, yards behind the ball, which sideline is "outside"]. Twins on the left, one receiver on the right.
const SLOT = { QB: [15, -4, 0], C: [15, 0, -1], X: [7, 0, -1], Y: [11.5, 0, -1], Z: [23, 0, 1] };

// The points a receiver runs through, from her spot (sx, sy). side: +1 if her sideline is at x=30, -1 at x=0.
export function routePath(sx, sy, side, id) {
  const r = ROUTES[id] || ROUTES.hitch, pts = [[sx, sy]];
  const y = Math.min(sy + r.stem, MAXY);
  if (r.stem) pts.push([sx, y]);
  if (r.back) { pts.push([sx, Math.max(sy + 1, y - r.back)]); return pts; }
  const dx = r.dir[0] * side, dy = r.dir[1];
  let k = 45;
  if (dx > 0) k = Math.min(k, (MAXX - sx) / dx);
  if (dx < 0) k = Math.min(k, (MINX - sx) / dx);
  if (dy > 0) k = Math.min(k, (MAXY - y) / dy);
  if (k > 0.01) pts.push([sx + dx * k, y + dy * k]);
  return pts;
}

// Where someone is after running `d` yards along a path. She stops at the end.
export function posOnPath(pts, d) {
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i], len = Math.hypot(bx - ax, by - ay);
    if (d <= len) { const k = len ? d / len : 0; return [ax + (bx - ax) * k, ay + (by - ay) * k]; }
    d -= len;
  }
  return pts[pts.length - 1].slice();
}
// Yards run before the cut (the stem). Used to time a throw.
const cutAt = (id) => ROUTES[id].stem + (ROUTES[id].back || 0);

// ---- Downs ----
// Where the ball is, in words. The field is 50 yards between the goal lines, so midfield is the 25.
export function spotName(y, mine = "own", theirs = "their") {
  const n = Math.round(y);
  if (n === FIELD.MID) return "midfield";
  return n < FIELD.MID ? `${mine} ${Math.max(0, n - FIELD.OWN_GOAL)}` : `${theirs} ${Math.max(0, FIELD.GOAL - n)}`;
}
export const newDrive = () => ({ los: FIELD.START, down: 1, phase: "mid" });
export const downsIn = (phase) => (phase === "mid" ? 4 : phase === "goal" ? 3 : 1);
// In a no-run zone (the 5 yards before midfield and before the goal line) the offense must pass.
export const inNoRunZone = (los) => (los >= FIELD.MID - RULES.NO_RUN && los < FIELD.MID) || (los >= FIELD.GOAL - RULES.NO_RUN && los < FIELD.GOAL);

// What a finished play does to the drive. kind: "td", "int", or "down" (the ball is dead at `spot`).
// Returns { drive } to keep going, or { end: "td" | "int" | "downs" | "safety" }, plus first: true on crossing midfield.
export function afterPlay(drive, kind, spot) {
  if (kind === "td") return { end: "td" };
  if (kind === "int") return { end: "int" };
  if (spot <= FIELD.OWN_GOAL) return { end: "safety" };
  if (drive.phase === "mid" && spot >= FIELD.MID) return { drive: { los: spot, down: 1, phase: "goal" }, first: true };
  if (drive.down >= downsIn(drive.phase)) return { end: "downs" };
  return { drive: { ...drive, los: spot, down: drive.down + 1 } };
}

// ---- Reading the defense ----
// A defender's look on one receiver: press (up close) or off (backed up), and which side of her she stands on
// (shade: -1 inside, 0 straight across, +1 outside). deep: is a safety deep in the middle?
// Returns the routes that beat that look. The simulation is tuned to agree (see the tests).
export function goodRoutes(look, deep) {
  const { press, shade } = look, out = [];
  if (press) {
    out.push("go");
    if (shade <= 0) out.push("corner");
    if (shade < 0) out.push("out");
    if (shade > 0) out.push("slant", "in");
    if (shade >= 0 && !deep) out.push("post");
  } else {
    out.push("hitch");
    if (shade >= 0) out.push("slant");
    if (shade <= 0) out.push("out");
    if (shade > 0) out.push("in");
  }
  return out;
}
export const lookWords = (look) => `${look.press ? "up close" : "backed off"}${look.shade < 0 ? ", on her inside" : look.shade > 0 ? ", on her outside" : ""}`;

// Made-up players for anyone who isn't signed in as a team member. The real roster is only sent to members,
// so a visitor plays with ordinary-sounding names picked at random from these lists, a new team every visit.
const FIRST = ["Emma", "Olivia", "Ava", "Sophia", "Mia", "Chloe", "Lily", "Grace", "Hannah", "Zoe", "Nora", "Ella",
  "Maya", "Leah", "Ruby", "Claire", "Audrey", "Natalie", "Julia", "Sadie", "Paige", "Brooke", "Kate", "Riley"];
const LAST = ["Carter", "Bennett", "Hughes", "Morgan", "Foster", "Parker", "Reed", "Collins", "Hayes", "Brooks", "Ward",
  "Sullivan", "Price", "Coleman", "Russell", "Jenkins", "Perry", "Powell", "Long", "Patterson", "Barnes", "Fisher"];
export function madeUpRoster(n = 8, rand = Math.random) {
  const take = (list) => list.map((v) => [rand(), v]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const first = take(FIRST), last = take(LAST), nums = take(Array.from({ length: 40 }, (_, i) => i + 1));
  return Array.from({ length: n }, (_, i) => ({ id: "demo-" + (i + 1), first: first[i], last: last[i], n: nums[i], you: false }));
}

// ---- Abilities ----
// Each of your players has four abilities from 1 to 5 that always add up to 12, so nobody is better overall:
// someone fast throws or defends a little worse. They are dealt by chance for every game, never kept, and
// never taken from anything about a real player.
export const ABILITIES = {
  speed: { name: "Speed", short: "SPD", what: "Runs her routes, runs with the ball and chases faster." },
  arm: { name: "Arm", short: "ARM", what: "At quarterback: throws faster and further, and stays accurate under pressure." },
  hands: { name: "Hands", short: "HND", what: "Catches the ball in tight coverage." },
  def: { name: "Defense", short: "DEF", what: "On defense: reacts quicker, reaches further for the flag and gets a hand on more passes." },
};
export const ABILITY_IDS = Object.keys(ABILITIES);
const AVG = Object.freeze({ speed: 3, arm: 3, hands: 3, def: 3 });
const cleanA = (a) => (a && ABILITY_IDS.every((k) => Number.isInteger(a[k]) && a[k] >= 1 && a[k] <= 5) ? { speed: a.speed, arm: a.arm, hands: a.hands, def: a.def } : { ...AVG });
// n sets of abilities, by chance: start everyone level, then move points from one ability to another.
export function dealAbilities(n, rand = Math.random) {
  return Array.from({ length: n }, () => {
    const a = { ...AVG };
    for (let k = 0; k < 4; k++) {
      const up = ABILITY_IDS[Math.floor(rand() * 4)], down = ABILITY_IDS[Math.floor(rand() * 4)];
      if (up !== down && a[up] < 5 && a[down] > 1) { a[up]++; a[down]--; }
    }
    return a;
  });
}
// A word for what she is best at this game.
export function abilityLabel(a) {
  const top = Math.max(...ABILITY_IDS.map((k) => a[k])), best = ABILITY_IDS.filter((k) => a[k] === top);
  if (top <= 3 || best.length > 2) return "All-rounder";
  if (best.length === 2) return { "speed+arm": "Scrambler", "speed+hands": "Deep threat", "speed+def": "Flag chaser", "arm+hands": "Playmaker", "arm+def": "Field general", "hands+def": "Ball hawk" }[best.join("+")];
  return { speed: "Speedster", arm: "Rocket arm", hands: "Sure hands", def: "Flag hawk" }[best[0]];
}
// How much an ability changes things: 3 is average and changes nothing.
const by = (p, k, per) => 1 + (((p && p.ab) || AVG)[k] - 3) * per;
const spd = (p) => by(p, "speed", 0.05);

// ---- A game ----
const ORD = ["1st", "2nd", "3rd", "4th"];
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pick = (R, list) => list[Math.floor(R() * list.length)];

// roster: [{ id, first, last, n, a }] from the team's roster (never stored here); a: her abilities for this
// game (see dealAbilities), average if left out. qbId: who you play as. five: the ids of the five you picked,
// in the order quarterback, center, left, slot, right; left out, five are picked by chance for each drive.
// auto: Auto QB. Your quarterback slides away from the rusher and throws to an open receiver by herself,
// so the person playing can think about the routes and tap for Boost. The game always plays with it on;
// only the tests switch it off, to throw at a moment of their own choosing. level: "easy", "normal" or "hard".
export function createGame({ seed = 1, roster = [], qbId = "", auto = true, five = null, level = "normal" } = {}) {
  const g = {
    rand: rng(seed), order: [], idx: 0,
    level: LEVELS[level] ? level : "normal",
    score: { us: 0, them: 0 },
    stats: { att: 0, comp: 0, yds: 0, td: 0, int: 0, sacked: 0, pulls: 0, sacks: 0, picks: 0, breakups: 0, plays: 0 },
    roster: roster.filter((p) => p && p.first).map((p) => ({ id: p.id, first: String(p.first), last: String(p.last || ""), n: p.n ?? null, a: cleanA(p.a) })),
    qbId, lineup: [], manual: false, auto: !!auto,
    routes: { ...STYLES.balanced.routes },
    style: { o: "balanced", d: "balanced" }, // the team plan, for offense and for defense
    target: null, // the receiver you told your quarterback to throw to: "C", "X", "Y", "Z" or nobody
    boost: { bar: 0, left: 0 }, // bar: 0 to 1. left: seconds of team boost still to go
    role: "safety", // on defense: "safety" or "rush"
    mode: "call", poss: "us", drive: null, play: null, result: null, acc: 0,
    input: { move: null, steer: null, qb: null }, // where your finger is: your defender, your runner, your quarterback
    specials: { us: charges(), them: charges() },
    events: [], // special moves as they happen: { id, by: "us" | "them" }; the page shows and clears them
  };
  for (let i = 0; i < RULES.DRIVES; i++) g.order.push("us", "them");
  if (Array.isArray(five)) {
    const picked = [...new Set(five)].map((id) => g.roster.find((p) => p.id === id)).filter(Boolean).slice(0, 5);
    if (picked.length) { g.lineup = fill(picked); g.manual = true; }
  }
  startDrive(g);
  return g;
}

const tagOf = (p) => (p.n != null ? String(p.n) : (p.first[0] + (p.last[0] || "")).toUpperCase());
// Make it five (a short roster is filled up with spare Rams) and give each her tag.
function fill(list) {
  const five = list.slice(0, 5);
  while (five.length < 5) five.push({ id: "", first: five.length ? `Ram ${five.length + 1}` : "You", last: "", n: null, a: { ...AVG } });
  return five.map((p) => ({ ...p, tag: tagOf(p) }));
}
// Five from the roster for this drive: you first, the rest in a new order each drive, so everyone gets in.
// Once you have picked your own five or made a substitution, the five stay as you left them.
function pickLineup(g) {
  if (g.manual && g.lineup.length === 5) return;
  const R = g.rand, you = g.roster.find((p) => p.id === g.qbId) || g.roster[0];
  const rest = g.roster.filter((p) => p !== you).map((p) => [R(), p]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  g.lineup = fill([you, ...rest].filter(Boolean));
}
// Who is not on the field.
export const bench = (g) => g.roster.filter((p) => !g.lineup.some((q) => q.id === p.id));
// Substitution, between plays. slot: 0 quarterback (and your own defender), 1 center, 2 left, 3 slot, 4 right.
// id: someone on the bench comes in for her, or someone already on the field swaps places with her.
export function substitute(g, slot, id) {
  if (g.mode !== "call" || !(slot >= 0 && slot < 5) || !id) return false;
  const at = g.lineup.findIndex((p) => p.id === id);
  if (at === slot) return false;
  if (at >= 0) [g.lineup[slot], g.lineup[at]] = [g.lineup[at], g.lineup[slot]];
  else {
    const p = g.roster.find((q) => q.id === id);
    if (!p) return false;
    g.lineup[slot] = { ...p, tag: tagOf(p) };
  }
  g.manual = true;
  suitUp(g);
  return true;
}
// Two players already on the field change places (slots as in substitute).
export function swapSpots(g, a, b) {
  if (g.mode !== "call" || a === b || !(a >= 0 && a < 5 && b >= 0 && b < 5)) return false;
  [g.lineup[a], g.lineup[b]] = [g.lineup[b], g.lineup[a]];
  g.manual = true;
  suitUp(g);
  return true;
}
// Give everyone lined up for this play the abilities of the player in her spot. The Visitors are all alike:
// average on Normal, see LEVELS.
function suitUp(g) {
  const P = g.play, us = g.poss === "us";
  for (const o of P.off) o.ab = us ? g.lineup[o.i].a : LEVELS[g.level].them;
  layoutDefense(g);
}

function startDrive(g) {
  g.poss = g.order[g.idx];
  g.drive = newDrive();
  pickLineup(g);
  setupPlay(g);
}

// Practice ("Show me how"): a fresh drive for one side, outside the order of a real game.
export function practiceDrive(g, poss) {
  g.poss = poss === "them" ? "them" : "us";
  g.drive = newDrive();
  pickLineup(g);
  setupPlay(g);
}

export const driveNumber = (g) => Math.floor(g.idx / 2) + 1;
export const downText = (g) => {
  const d = g.drive;
  if (d.phase === "xp") return `Extra point · ${d.xp} point${d.xp > 1 ? "s" : ""} from the ${FIELD.GOAL - d.los}`;
  const to = d.phase === "mid" ? `${FIELD.MID - d.los} to midfield` : `${FIELD.GOAL - d.los} to score`;
  const us = g.poss === "us";
  const at = spotName(d.los, us ? "your" : "their", us ? "their" : "your");
  return `${ORD[d.down - 1]} of ${downsIn(d.phase)} · ${at[0].toUpperCase()}${at.slice(1)} · ${to}`;
};
// The name shown for one of your five. On offense the order is QB, C, X, Y, Z.
// On defense it is you, the other middle defender, then the three who cover X, Y and Z.
const nameOf = (g, i) => (g.lineup[i] ? g.lineup[i].first : "Ram");

// Line everyone up for the next play.
function setupPlay(g) {
  const R = g.rand, us = g.poss === "us", y0 = g.drive.los;
  const off = ["QB", "C", "X", "Y", "Z"].map((role, i) => {
    const [x, dy, side] = SLOT[role];
    return { role, i, x, y: y0 + dy, x0: x, y0: y0 + dy, vx: 0, vy: 0, side, route: null, path: null, mine: us, extra: 0 };
  });
  // The defense's call for this play.
  const call = { deep: R() < 0.6, rush: R() < 0.72, rushX: R() < 0.5 ? 12 : 18,
    looks: [1, 2, 3].map(() => ({ press: R() < 0.5, shade: pick(R, [-1, 0, 1]) })) };
  if (!us) {
    // You pick your own job; the other middle defender does the other one.
    call.deep = true; call.rush = true;
    for (const o of off.slice(1)) o.route = pick(R, o.role === "C" ? CENTER_ROUTES : ROUTE_IDS);
  }
  g.play = { t: 0, rt: 0, phase: "pre", los: y0, off, def: [], call, ball: null, target: -1, pick: 0, recvK: 1, carrier: null, tRun: 0, cpu: null, sep: null, puller: null,
    armed: { fire: false, read: false },
    // Special moves in effect: each is the time it ends. freezeFrom: when the freeze starts. read: the receiver shown.
    fx: { pump: 0, turbo: 0, dash: 0, dasher: null, freezeFrom: 0, freeze: 0, read: -1, jump: false },
    plan: {} }; // the other team's special moves for this play
  suitUp(g);
  g.mode = "call";
  g.result = null;
  g.input.move = g.input.steer = g.input.qb = null;
}

function layoutDefense(g) {
  const P = g.play, us = g.poss === "us", y0 = P.los, call = P.call;
  const mk = (role, x, y, extra) => ({ role, x, y: Math.min(y, MAXY), vx: 0, vy: 0, mine: !us, human: false, ...extra });
  const def = [];
  // Your team plan on defense: everybody backs off (safe) or plays up close (bold).
  const plan = us ? "balanced" : g.style.d;
  call.looks.forEach((called, k) => {
    const o = P.off[k + 2], look = plan === "balanced" ? called : { ...called, press: plan === "bold" };
    def.push(mk("CB", clamp(o.x + o.side * look.shade * 1.6, 0.8, 29.2), y0 + (look.press ? 1.5 : 7), { cover: k + 2, look, turned: look.press, li: k + 2, name: us ? "" : nameOf(g, k + 2) }));
  });
  const human = us ? "" : g.role === "rush" ? "R" : "S";
  // The safety is deep in the middle, or up on the center.
  def.push(mk("S", 15, y0 + (call.deep ? 14 : 3.5), { deep: call.deep, cover: 1, look: { press: true, shade: 0 }, turned: true, human: human === "S", li: human === "S" ? 0 : 1, name: us ? "" : nameOf(g, human === "S" ? 0 : 1) }));
  // The rusher starts 7 yards from the line of scrimmage. If she doesn't rush, she guards the short middle.
  def.push(mk("R", call.rushX, y0 + RULES.RUSH, { rush: call.rush, human: human === "R", li: human === "R" ? 0 : 1, name: us ? "" : nameOf(g, human === "R" ? 0 : 1) }));
  for (const d of def) { d.x0 = d.x; d.y0 = d.y; d.ab = us ? LEVELS[g.level].them : g.lineup[d.li].a; }
  P.def = def;
}
// Set the defense's call by hand: { deep, rush, rushX, looks: [{ press, shade } x3] }. The tests use this.
export function setDefense(g, call) {
  if (g.mode !== "call") return;
  g.play.call = { ...g.play.call, ...call };
  layoutDefense(g);
}

// ---- What the person playing can do ----
export function setRoute(g, role, id) {
  if (g.mode !== "call" || g.poss !== "us" || !ROUTES[id] || !RECEIVERS.includes(role)) return;
  if (role === "C" && !CENTER_ROUTES.includes(id)) return;
  g.routes[role] = id;
}
export function setRole(g, role) {
  if (g.mode !== "call" || g.poss !== "them" || (role !== "safety" && role !== "rush")) return;
  g.role = role;
  layoutDefense(g);
}
export function setAuto(g, on) { g.auto = !!on; }
// The team plan, for the side you are on right now. On offense it also hands out the routes.
export function setStyle(g, id) {
  if (g.mode !== "call" || !STYLES[id]) return false;
  if (g.poss === "us") { g.style.o = id; g.routes = { ...STYLES[id].routes }; }
  else { g.style.d = id; layoutDefense(g); }
  return true;
}
// Pick who your quarterback throws to, before the snap: she throws as soon as that receiver has made her
// cut. Tap a name yourself and the ball still goes where you say. role: "C", "X", "Y", "Z", or nothing for nobody.
export function setTarget(g, role) {
  if (g.mode !== "call" || g.poss !== "us" || (role && !RECEIVERS.includes(role))) return false;
  g.target = role || null;
  return true;
}
// Tap, tap, tap: the team's boost bar fills, and the tap that fills it sets off the team boost. See HUSTLE.
// While the boost is on, taps add nothing: the bar is counting down.
export function hustle(g) {
  if (g.mode !== "live") return false;
  const b = g.boost;
  if (b.left <= 0) {
    b.bar = Math.min(1, b.bar + 1 / LEVELS[g.level].taps);
    if (b.bar > 1 - 1e-9) { b.bar = 1; b.left = HUSTLE.secs; g.events.push({ id: "boost", by: "us" }); }
  }
  return true;
}
// Is the team boost on, and how much faster is your team right now?
const boosted = (g) => g.boost.left > 0;
const teamK = (g) => (boosted(g) ? HUSTLE.team : 1);
export function snap(g) {
  if (g.mode !== "call") return;
  const P = g.play, us = g.poss === "us";
  for (const o of P.off.slice(1)) {
    if (us) o.route = g.routes[o.role];
    o.path = routePath(o.x0, o.y0, o.side, o.route);
  }
  if (!us) {
    // Their quarterback looks at her receivers in an order she picked before the snap.
    const reads = [1, 2, 3, 4].map((i) => [g.rand(), i]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    P.cpu = { reads, i: 0, at: readTime(P.off[reads[0]]), locked: false };
    if (P.armed.read) lockRead(g);
  }
  // The other team's special moves: each once a game, at a moment of its own choosing.
  const theirs = g.specials.them, R = g.rand, keen = LEVELS[g.level].moves, roll = (id, chance) => theirs[id] > 0 && R() < chance * keen;
  if (us) P.plan = { freezeAt: roll("freeze", 0.16) ? 0.3 + R() * 0.5 : null, dash: roll("dash", 0.3), read: roll("read", 0.16) };
  else P.plan = { pumpAt: roll("pump", 0.2) ? 0.6 + R() * 0.4 : null, fire: roll("fire", 0.2), turbo: roll("turbo", 0.3) };
  P.pick = us && g.target ? RECEIVERS.indexOf(g.target) + 1 : 0;
  P.phase = "pocket";
  g.mode = "live";
  g.acc = 0;
}
const readTime = (o) => Math.max(0.9, cutAt(o.route) / (V.recv * spd(o)) + 0.3);

// How far her quarterback can throw.
const reachOf = (qb, fire) => (MAX_THROW + ((qb.ab || AVG).arm - 3) * ARM_REACH) * (fire ? FIRE_REACH : 1);
// Would this throw be a Fire Pass? Armed by you before the throw, or chosen by their quarterback.
const firing = (g) => { const us = g.poss === "us"; return g.specials[us ? "us" : "them"].fire > 0 && (us ? g.play.armed.fire : !!g.play.plan.fire); };
// Where a throw to receiver i would go if it left now: the ball leads her to where she will be.
function aim(g, i, fire) {
  const P = g.play, qb = P.off[0], o = P.off[i], v = V.recv * spd(o), k = g.poss === "us" ? teamK(g) : 1;
  const speed = V.ball * (fire ? 1.5 : 1) * by(qb, "arm", 0.08), frozen = Math.max(0, P.fx.freeze - Math.max(P.t, P.fx.freezeFrom));
  let T = 0.5, to;
  for (let n = 0; n < 5; n++) {
    const run = Math.max(0, T - frozen);
    to = posOnPath(o.path, v * (P.rt + run) + o.extra + v * (k - 1) * run);
    T = Math.max(0.3, Math.hypot(to[0] - qb.x, to[1] - qb.y) / speed);
  }
  // Too far for her arm: the ball comes down short of the receiver, as far as she can throw it.
  const len = Math.hypot(to[0] - qb.x, to[1] - qb.y), reach = reachOf(qb, fire), short = len > reach;
  if (short) { to = [qb.x + ((to[0] - qb.x) * reach) / len, qb.y + ((to[1] - qb.y) * reach) / len]; T = Math.max(0.3, reach / speed); }
  return { to, T, k, short, len: Math.min(len, reach) };
}
// Can the quarterback reach receiver i with a throw right now?
export function inRange(g, i) {
  const P = g.play;
  return !!(P && P.off[i] && P.off[i].path) && !aim(g, i, firing(g)).short;
}

// Throw to receiver i (1 = C, 2 = X, 3 = Y, 4 = Z).
export function throwTo(g, i, hurried = false) {
  const P = g.play;
  if (g.mode !== "live" || P.phase !== "pocket" || P.t < 0.25 || !(i >= 1 && i <= 4)) return false;
  const qb = P.off[0], us = g.poss === "us", team = us ? "us" : "them";
  const fire = firing(g);
  if (fire) { spend(g, team, "fire"); P.armed.fire = false; }
  const { to, T, k, len, short } = aim(g, i, fire);
  P.ball = { fx: qb.x, fy: qb.y, x: qb.x, y: qb.y, to: { x: to[0], y: to[1] }, T, t: 0, len, hurried, fire, short };
  P.recvK = k; // the receivers keep the speed they had when the ball left, so it comes down where she is
  // Their Eagle Eye: the whole defense breaks on your throw.
  if (us && P.plan.read && g.specials.them.read > 0) { spend(g, "them", "read"); P.fx.jump = true; }
  P.target = i;
  P.phase = "air";
  qb.vx = qb.vy = 0;
  return true;
}
// Nobody to throw to: the quarterback throws the ball out of bounds on purpose. The down is used, but
// nobody can intercept it. Auto QB and their quarterback do this by themselves.
function throwAway(g) {
  const P = g.play, qb = P.off[0], x = qb.x < FIELD.W / 2 ? -2 : FIELD.W + 2, y = P.los + 7;
  P.ball = { fx: qb.x, fy: qb.y, x: qb.x, y: qb.y, to: { x, y }, T: Math.max(0.3, Math.hypot(x - qb.x, y - qb.y) / V.ball), t: 0, len: Math.hypot(x - qb.x, y - qb.y), hurried: false, fire: false, away: true };
  P.target = -1; P.phase = "air"; qb.vx = qb.vy = 0;
}

function spend(g, team, id) {
  g.specials[team][id]--;
  g.events.push({ id, by: team });
}
// Eagle Eye: their quarterback has made up her mind, and you can see it.
function lockRead(g) {
  const P = g.play;
  if (!P.cpu) return;
  P.cpu.locked = true;
  P.fx.read = P.cpu.reads[P.cpu.i];
}
// Can you use this special move right now?
export function canUse(g, id) {
  const P = g.play, sp = SPECIALS[id], call = g.mode === "call", live = g.mode === "live";
  if (!sp || !P || g.specials.us[id] < 1 || (sp.side === "o") !== (g.poss === "us")) return false;
  if (id === "fire") return call || (live && P.phase === "pocket");
  if (id === "pump") return live && P.phase === "pocket" && P.t >= P.fx.pump;
  if (id === "turbo") return live && P.phase === "run";
  if (id === "dash") return live && P.t >= P.fx.dash;
  if (id === "freeze") return live && P.phase === "pocket";
  if (id === "read") return call || (live && P.phase === "pocket");
  return false;
}
// Use one. Fire Pass is switched on (or off again) and is only spent when the ball is thrown.
export function useSpecial(g, id) {
  if (!canUse(g, id)) return false;
  const P = g.play;
  if (id === "fire") { P.armed.fire = !P.armed.fire; return true; }
  spend(g, "us", id);
  if (id === "pump") P.fx.pump = P.t + FX.pump;
  if (id === "turbo") P.fx.turbo = P.tRun + FX.turbo;
  if (id === "dash") { P.fx.dash = P.t + FX.dash; P.fx.dasher = P.def.find((d) => d.human); }
  if (id === "freeze") { P.fx.freezeFrom = P.t; P.fx.freeze = P.t + FX.freeze; }
  if (id === "read") { P.armed.read = true; P.fx.jump = true; lockRead(g); }
  return true;
}

// Run the clock forward. Call it every frame with the seconds since the last call.
export function tick(g, seconds) {
  if (g.mode !== "live") return;
  g.acc += Math.min(seconds, 0.1);
  while (g.acc >= STEP && g.mode === "live") { g.acc -= STEP; step(g); }
}

// ---- One step of a live play ----
function moveToward(d, tx, ty, max, accel = ACCEL) {
  const dx = tx - d.x, dy = ty - d.y, len = Math.hypot(dx, dy);
  const want = Math.min(max, len * 7), wx = len ? (dx / len) * want : 0, wy = len ? (dy / len) * want : 0;
  const ax = wx - d.vx, ay = wy - d.vy, a = Math.hypot(ax, ay), lim = accel * STEP;
  if (a > lim) { d.vx += (ax / a) * lim; d.vy += (ay / a) * lim; } else { d.vx = wx; d.vy = wy; }
  d.x = clamp(d.x + d.vx * STEP, 0.3, FIELD.W - 0.3);
  d.y = clamp(d.y + d.vy * STEP, 0.3, FIELD.L - 0.3);
}

// Where a covering defender thinks her receiver is: she sees her a moment late and guesses forward.
function seen(P, o, react, shade = 0) {
  // A cut toward the side she is standing on is easy for her; a cut away from it takes her longer to follow.
  const r = ROUTES[o.route], cut = r.dir ? Math.sign(r.dir[0]) : 0;
  const v = V.recv * spd(o);
  if (cut && shade && P.rt > (r.stem - o.extra) / v) react *= cut === shade ? 0.3 : 1.3;
  const t = Math.max(0, P.rt - react), a = posOnPath(o.path, v * t + o.extra), b = posOnPath(o.path, v * Math.max(0, t - 0.1) + o.extra);
  const k = Math.min(react, P.rt) / 0.1;
  return { x: a[0] + (a[0] - b[0]) * k, y: a[1] + (a[1] - b[1]) * k, rx: a[0], ry: a[1], still: Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.2 && t > 0.3 };
}

// How close she has to get to pull a flag. Flag Dash reaches further, and so does your team with the boost on.
const reach = (P, d, boost = false) => PULL * by(d, "def", 0.1) * (P.fx.dasher === d && P.t < P.fx.dash ? BOOST.dashReach : 1) * (boost && d.mine ? 1 + HUSTLE.reach : 1);
// Knocked down by Turbo or a Fire Pass: she can't move or pull a flag for a moment.
const down = (P, d) => P.t < (d.stun || 0);

function coverTarget(g, d, T) {
  const P = g.play, o = P.off[d.cover], s = seen(P, o, T.react * by(d, "def", -0.12), d.look.shade), sx = o.side * d.look.shade;
  if (!d.turned) {
    // Backed off: give ground and keep her in front, until she cuts, stops or gets close.
    if (Math.abs(s.rx - o.x0) > 0.7 || s.still || d.y - s.ry < 2.6) d.turned = true;
    else return [s.rx + sx * 1.6, Math.max(d.y, s.ry + 6), V.pedal];
  }
  return [s.x + sx * 1.1, s.y + 0.5, T.cover];
}

function step(g) {
  const P = g.play, us = g.poss === "us", T = us ? DEF.cpu : DEF.mates, qb = P.off[0];
  P.t += STEP;
  const fx = P.fx, frozen = P.t >= fx.freezeFrom && P.t < fx.freeze;
  // Freeze stops the receivers' routes (and their quarterback's timing) for a moment.
  if (!frozen) P.rt += STEP; else if (P.cpu) P.cpu.at += STEP;
  // The team boost runs down while the ball is live, and the bar with it.
  const B = g.boost, team = teamK(g), on = boosted(g);
  if (B.left > 0) { B.left = Math.max(0, B.left - STEP); B.bar = B.left / HUSTLE.secs; }
  if (P.phase === "pocket") {
    const plan = P.plan;
    if (plan.freezeAt != null && P.t >= plan.freezeAt) { plan.freezeAt = null; spend(g, "them", "freeze"); fx.freezeFrom = P.t; fx.freeze = P.t + FX.freeze; }
    if (plan.pumpAt != null && P.t >= plan.pumpAt) { plan.pumpAt = null; spend(g, "them", "pump"); fx.pump = P.t + FX.pump; }
  }

  if (P.phase !== "run") {
    const k = !us ? 1 : P.phase === "air" ? P.recvK : team;
    for (const o of P.off.slice(1)) {
      if (k !== 1 && !frozen) o.extra += V.recv * spd(o) * (k - 1) * STEP;
      const [x, y] = posOnPath(o.path, V.recv * spd(o) * P.rt + o.extra);
      o.vx = (x - o.x) / STEP; o.vy = (y - o.y) / STEP; o.x = x; o.y = y;
    }
  } else runCarrier(g, team);

  // Defense.
  const ballTo = P.phase === "air" ? P.ball.to : null, c = P.carrier;
  for (const d of P.def) {
    if (down(P, d)) { d.vx = d.vy = 0; continue; }
    let tx, ty, max;
    if (d.human && g.input.move) { tx = g.input.move.x; ty = g.input.move.y; max = V.human; }
    else {
      // On her own, your defender does her job.
      if (c) {
        const lead = Math.min(0.55, dist(d, c) / 8);
        tx = c.x + c.vx * lead; ty = c.y + c.vy * lead; max = d.human ? V.human : T.pursue;
      } else if (d.role === "CB" || (d.role === "S" && !d.deep)) {
        [tx, ty, max] = coverTarget(g, d, T);
        if (ballTo && P.target === d.cover) { tx = (tx + ballTo.x) / 2; ty = (ty + ballTo.y) / 2; }
      } else if (d.role === "S") {
        // Deep safety: stay over the top of the deepest receiver, then run to the ball once it is thrown.
        if (ballTo) { tx = ballTo.x; ty = ballTo.y; max = T.deep; }
        else {
          const deepest = P.off.slice(1).reduce((a, b) => (b.y > a.y ? b : a));
          const far = deepest.y > P.los + 8;
          tx = far ? 15 + (deepest.x - 15) * 0.45 : 15; ty = Math.max(d.y0, deepest.y + 5); max = V.pedal;
        }
      } else if (d.rush) { tx = qb.x; ty = qb.y; max = d.human ? V.human * 0.8 : T.rush; if (ballTo) { tx = ballTo.x; ty = ballTo.y; } }
      else {
        // Not rushing: guard the short middle and pick up anyone who crosses it.
        if (ballTo) { tx = ballTo.x; ty = ballTo.y; max = T.deep; }
        else {
          const near = P.off.slice(1).filter((o) => o.y < P.los + 9).sort((a, b) => Math.abs(a.x - d.x) - Math.abs(b.x - d.x))[0];
          tx = near && Math.abs(near.x - 15) < 9 ? near.x : 15; ty = P.los + 4.5; max = T.cover * 0.8;
        }
      }
    }
    // Pump Fake: the coverage bites and stands still. Your own defender never has to.
    if (P.t < fx.pump && !d.human && !c) { d.vx = d.vy = 0; continue; }
    max *= spd(d);
    if (!us) max *= team;
    if (fx.jump && ballTo) max *= BOOST.jump;
    const dashing = fx.dasher === d && P.t < fx.dash;
    moveToward(d, tx, clamp(ty, 0.5, FIELD.L - 0.5), dashing ? max * BOOST.dash : max, dashing ? 200 : ACCEL);
  }

  if (P.phase === "pocket") {
    const up = P.def.filter((d) => !down(P, d)), rusher = (up.length ? up : P.def).reduce((a, b) => (dist(b, qb) < dist(a, qb) ? b : a));
    const gap = dist(rusher, qb);
    if (gap < reach(P, rusher, on) && !down(P, rusher)) { P.puller = rusher; return finish(g, "sack"); }
    if (P.t >= RULES.CLOCK) return finish(g, "clock");
    if (!us) cpuQuarterback(g, rusher, gap);
    else yourQuarterback(g, rusher, gap, team);
  } else if (P.phase === "air") {
    const b = P.ball;
    b.t += STEP;
    const k = Math.min(1, b.t / b.T);
    b.x = b.fx + (b.to.x - b.fx) * k; b.y = b.fy + (b.to.y - b.fy) * k;
    if (b.t >= b.T) resolveCatch(g);
  }
}

// A quarterback on her own slides sideways, away from the rusher, once the rusher is close.
function slide(qb, rusher, gap) {
  if (gap < 6) {
    const dir = qb.x === rusher.x ? (qb.x < 15 ? 1 : -1) : Math.sign(qb.x - rusher.x);
    const nx = clamp(qb.x + dir * V.qb * spd(qb) * STEP, 7, 23);
    qb.vx = (nx - qb.x) / STEP; qb.x = nx;
  } else qb.vx = 0;
  qb.vy = 0;
}
const openBy = (P, i) => Math.min(...P.def.map((d) => dist(d, P.off[i])));

// Your quarterback. If you picked a target before the snap, she throws to her as soon as she has made her
// cut. Otherwise (Auto QB) she moves and throws by herself: to a receiver who has made her cut and has
// space, the deeper one if two are open. If the routes you picked are covered, she has nothing good.
// Nobody throws further than her arm reaches. How picky Auto QB is comes from the team plan.
// input.qb (the arrow keys on a computer) moves her by hand; she may not cross the line with the ball.
function yourQuarterback(g, rusher, gap, fast = 1) {
  const P = g.play, qb = P.off[0], to = g.input.qb;
  if (to) moveToward(qb, clamp(to.x, 1.5, FIELD.W - 1.5), clamp(to.y, Math.max(0.5, P.los - 9), P.los - 1), V.scramble * spd(qb) * fast);
  else if (g.auto) slide(qb, rusher, gap);
  else qb.vx = qb.vy = 0;
  if (P.t < 0.6) return;
  const rushed = gap < 2.4 && P.t > 0.7;
  if (P.pick) {
    // Your target gets the ball as soon as she has made her cut (sooner, in a hurry, if the rusher is on top
    // of your quarterback), unless a defender is all over her. Your quarterback does not force it: then
    // she looks for somebody else (and with Auto QB off, as in the tests, she holds the ball).
    const made = P.rt >= readTime(P.off[P.pick]), free = openBy(P, P.pick) >= TUNE.target && inRange(g, P.pick);
    if (free && (made || rushed)) return void throwTo(g, P.pick, !made);
    if (!g.auto || (!made && !rushed)) return;
  }
  if (!g.auto) return;
  const plan = STYLES[g.style.o], all = [1, 2, 3, 4].filter((i) => inRange(g, i)), ready = all.filter((i) => P.rt >= readTime(P.off[i]));
  const score = (i) => openBy(P, i) + (P.off[i].y - P.los) * plan.deep;
  const best = (list) => list.reduce((a, b) => (score(b) > score(a) ? b : a));
  // Out of time: the best one left, or out of bounds if that would be a throw into a crowd.
  const lastChance = (list, hurried) => { const i = list.length ? best(list) : 0; if (i && openBy(P, i) >= plan.risk) throwTo(g, i, hurried); else throwAway(g); };
  if (rushed) return lastChance(ready.length ? ready : all, true);
  const open = ready.filter((i) => openBy(P, i) >= plan.open);
  if (open.length) return void throwTo(g, best(open));
  if (P.t > RULES.CLOCK - 1) lastChance(all, false);
}

// Their quarterback: move away from the rusher, look at one receiver after another, throw to an open one
// she can reach.
function cpuQuarterback(g, rusher, gap) {
  const P = g.play, qb = P.off[0], c = P.cpu;
  slide(qb, rusher, gap);
  const open = (i) => (inRange(g, i) ? openBy(P, i) : -1);
  const best = () => c.reads.reduce((a, b) => (open(b) > open(a) ? b : a));
  // To the one she chose, if she can reach her. With nobody in reach she throws it away.
  const let_go = (i, hurried) => (c.locked || open(i) >= 0 ? throwTo(g, i, hurried) : throwAway(g));
  if (gap < 2.4 && P.t > 0.7) return void let_go(c.locked || (g.rand() < 0.5 && open(c.reads[c.i]) >= 0) ? c.reads[c.i] : best(), true);
  if (P.t < c.at) return;
  const i = c.reads[c.i];
  if (c.locked || open(i) >= 2.4 + g.rand() * 0.8) return void throwTo(g, i);
  if (c.i < c.reads.length - 1) { c.i++; c.at = Math.max(P.t + 0.45, readTime(P.off[c.reads[c.i]])); }
  else if (P.t > c.at + 0.5) let_go(best(), false);
}

function resolveCatch(g) {
  const P = g.play, R = g.rand, b = P.ball;
  if (b.away) return finish(g, "incomplete", "away");
  const o = P.off[P.target];
  let near = P.def[0];
  for (const d of P.def) if (dist(d, b.to) < dist(near, b.to)) near = d;
  const sep = dist(near, b.to);
  P.sep = sep; P.near = near;
  // With the team boost on your defenders get a hand on more passes; a rushed throw is a little off.
  // Good hands hold on in a crowd; a good defender gets closer to the ball; a strong arm is less bothered by the rush.
  const qb = P.off[0], arm = (qb.ab || AVG).arm - 3;
  const d = sep - (near.mine && boosted(g) ? HUSTLE.hands : 0) - (b.hurried ? Math.max(0.3, 0.9 - arm * 0.25) : 0) + ((o.ab || AVG).hands - 3) * 0.3 - ((near.ab || AVG).def - 3) * 0.25, r = R();
  let out = "catch";
  if (b.short) out = "long";
  else if (b.fire) out = "catch";
  else if (d < 0.9) out = r < 0.34 ? "int" : r < 0.86 ? "breakup" : "catch";
  else if (d < 1.7) out = r < 0.07 ? "int" : r < 0.52 ? "breakup" : "catch";
  else if (d < 2.4) out = r < 0.14 ? "breakup" : "catch";
  if (out === "int") return finish(g, "int");
  if (out !== "catch") return finish(g, "incomplete", out);
  P.carrier = o; P.catchY = o.y; P.phase = "run"; P.tRun = 0;
  o.vx = o.vy = 0;
  // Fire Pass: the blast where it lands knocks the defenders around her off their feet.
  if (b.fire) for (const z of P.def) if (dist(z, b.to) < FX.blast) { z.stun = P.t + FX.stun; P.fx.knocked = (P.fx.knocked || 0) + 1; }
  if (o.y >= FIELD.GOAL) return finish(g, "td");
  if (g.poss === "them" && P.plan.turbo && g.specials.them.turbo > 0) { spend(g, "them", "turbo"); P.fx.turbo = FX.turbo; }
}

// The girl with the ball. She dodges on her own, yours and theirs. input.steer (the arrow keys on a computer) steers yours by hand.
function runCarrier(g, fast = 1) {
  const P = g.play, c = P.carrier, us = g.poss === "us";
  P.tRun += STEP;
  let dx = 0, dy = 1;
  const steer = us && g.input.steer;
  if (steer) { dx = steer.x - c.x; dy = Math.max(2.5, steer.y - c.y); }
  else {
    // Lean away from the closest defender ahead, and away from the sidelines.
    const ahead = P.def.filter((d) => d.y > c.y - 1 && dist(d, c) < 7).sort((a, b) => dist(a, c) - dist(b, c))[0];
    if (ahead) dx = (c.x >= ahead.x ? 1 : -1) * 0.9;
    if (c.x < 3) dx = 0.6; if (c.x > 27) dx = -0.6;
  }
  const len = Math.hypot(dx, dy), sp = V.carry * spd(c) * Math.min(1, 0.3 + P.tRun / 0.45) * (P.tRun < P.fx.turbo ? BOOST.turbo : 1) * (us ? fast : 1);
  // Their Flag Dash: the closest chaser goes for it once she is near.
  if (us && P.plan.dash && g.specials.them.dash > 0) {
    const near = P.def.reduce((a, z) => (dist(z, c) < dist(a, c) ? z : a));
    if (dist(near, c) < 4.5) { P.plan.dash = false; spend(g, "them", "dash"); P.fx.dash = P.t + FX.dash; P.fx.dasher = near; }
  }
  c.vx = (dx / len) * sp; c.vy = (dy / len) * sp;
  c.x += c.vx * STEP; c.y += c.vy * STEP;
  if (c.y >= FIELD.GOAL) return finish(g, "td");
  if (c.x < 0.3 || c.x > FIELD.W - 0.3) return finish(g, "down", "out");
  const turbo = P.tRun < P.fx.turbo;
  for (const d of P.def) {
    if (down(P, d) || dist(d, c) >= reach(P, d, boosted(g))) continue;
    // Turbo: nobody can pull her flag. A defender who gets to her bounces off and falls down.
    if (turbo) { d.stun = P.t + FX.stun; P.fx.knocked = (P.fx.knocked || 0) + 1; continue; }
    P.puller = d; return finish(g, "down", "flag");
  }
  if (P.tRun > 15) finish(g, "down", "flag");
}

// ---- The play is over: score it, move the chains, and say what happened ----
function finish(g, kind, how = "") {
  const P = g.play, d = g.drive, us = g.poss === "us", st = g.stats, team = us ? "us" : "them", other = us ? "them" : "us";
  const qb = P.off[0], o = P.target > 0 ? P.off[P.target] : null, xp = d.phase === "xp";
  P.phase = "done"; g.mode = "dead";
  const byYou = !!(P.puller && P.puller.human) || !!(P.near && P.near.human && (kind === "int" || how === "breakup"));
  let spot = d.los;
  if (kind === "down") spot = clamp(Math.round(P.carrier.y), 0, FIELD.GOAL - 1);
  if (kind === "sack") spot = clamp(Math.round(qb.y), 0, d.los);
  if (kind === "td") spot = FIELD.GOAL;
  const yards = spot - d.los, thrown = P.target > 0;
  const res = { kind, how, yards, spot, target: P.target, byYou, title: "", ref: "", tip: "", end: null, first: false, button: "Next play" };

  // Stats are yours: passing when you have the ball, flag pulls and the rest when you defend.
  st.plays++;
  if (us) {
    if (thrown || how === "away") st.att++;
    if (kind === "down" || kind === "td") { st.comp++; if (!xp) st.yds += yards; }
    if (kind === "td" && !xp) st.td++;
    if (kind === "int") st.int++;
    if (kind === "sack") st.sacked++;
  } else if (byYou) {
    if (kind === "down") st.pulls++;
    if (kind === "sack") st.sacks++;
    if (kind === "int") st.picks++;
    if (how === "breakup") st.breakups++;
  }

  let step;
  if (xp) {
    step = { end: "xp" };
    res.good = kind === "td";
    if (res.good) g.score[team] += d.xp;
  } else {
    step = afterPlay(d, kind === "td" || kind === "int" ? kind : "down", spot);
    if (step.end === "td") g.score[team] += 6;
    if (step.end === "safety") g.score[other] += 2;
  }
  res.end = step.end || null; res.first = !!step.first;
  if (step.drive) g.drive = step.drive;
  describe(g, res, o, xp);
  g.result = res;
}

function describe(g, res, o, xp) {
  const P = g.play, us = g.poss === "us", { kind, how, yards } = res;
  const who = o ? (us ? nameOf(g, o.i) : "their receiver") : "";
  const puller = P.puller ? (P.puller.human ? "You" : P.puller.name || "A defender") : "";
  const gain = yards > 0 ? `+${yards} yard${yards === 1 ? "" : "s"}` : yards < 0 ? `${yards} yard${yards === -1 ? "" : "s"}` : "no gain";
  const look = o && o.i >= 2 ? P.def.find((d) => d.cover === o.i && d.role === "CB").look : null;
  const better = look ? goodRoutes(look, P.call.deep).filter((r) => r !== o.route).slice(0, 2).map((r) => ROUTES[r].name).join(" or ") : "";

  if (xp) {
    res.title = res.good ? `Extra point is good · +${g.drive.xp}` : "Extra point is no good";
    res.ref = res.good ? "She caught it in the end zone." : kind === "int" ? "Intercepted. No points." : "The ball has to be caught in the end zone on this one play.";
  } else if (kind === "td") {
    res.title = us ? `Touchdown, ${who}!` : "Touchdown, Visitors";
    res.ref = us ? "6 points. Next: 1 extra point from the 5-yard line, or 2 from the 10." : "6 points for them. Now stop the extra point.";
    if (!us) res.tip = "Stay between your receiver and the goal line, and break on the ball as soon as it is thrown.";
  } else if (kind === "down") {
    res.title = us ? `${who} catches it · ${gain}` : `${how === "flag" ? `${puller || "A defender"} pulled the flag` : "Out of bounds"} · they got ${gain}`;
    res.ref = how === "out" ? "She stepped out of bounds, so the play is dead there." : "Flag pulled. The ball is spotted where it was when the flag came off.";
    if (us && P.sep != null && P.sep > 2.4 && yards < 8) res.tip = "She was open. After the catch, hold your finger where you want her to run and cut away from the defender.";
    if (!us && res.byYou) res.tip = "Nice. You went for the flag, not the player. No tackling or holding in flag football.";
  } else if (kind === "incomplete") {
    res.title = us ? "Incomplete" : res.byYou && how === "breakup" ? "You knocked it down!" : "Their pass is incomplete";
    res.ref = how === "long" ? "Too far to throw. The ball came down short of her and hit the ground, so the play is dead."
      : how === "away" ? `Nobody was open, so ${us ? "your" : "their"} quarterback threw it out of bounds. The down is used, but a ball thrown away can't be intercepted.`
      : "The ball hit the ground, so the play is dead. The down is used, and the ball stays where it was.";
    if (how === "away") { res.title = us ? "Thrown away" : "They threw it away"; if (us) res.tip = "Smart. Next play, pick a route that gets somebody open sooner."; }
    else if (how === "long") { if (us) res.tip = "Throw sooner, before she runs out of reach, or pick a shorter route."; }
    else if (us && look) res.tip = `${who}'s defender was ${lookWords(look)}.${better ? ` Try a ${better} against that look.` : ""}`;
    else if (us) res.tip = "A defender was right on her. Look for the receiver with space around her.";
  } else if (kind === "int") {
    res.title = us ? "Intercepted" : res.byYou ? "You picked it off!" : "Interception, Rams!";
    res.ref = us ? "A defender caught it, so the Visitors get the ball." : "A defender caught the pass, so the Rams get the ball back.";
    if (us && look) res.tip = `${who}'s defender was ${lookWords(look)} and sitting on that route.${better ? ` A ${better} runs away from her.` : ""}`;
    else if (us) res.tip = "Never throw to a covered receiver. Throwing it away costs a down. An interception costs the ball.";
  } else if (kind === "sack") {
    res.title = us ? `Flag pulled on the quarterback · ${gain}` : `${puller === "You" ? "You" : puller} got the quarterback · ${gain}`;
    res.ref = "The rusher started 7 yards back and got there before the throw. The ball is spotted where the quarterback was.";
    if (us) res.tip = "When a rusher is coming you have about 3 seconds. Pick a short route for somebody and throw it early.";
    else if (res.byYou) res.tip = "Rushers have to start 7 yards from the line of scrimmage. You timed it well.";
  } else if (kind === "clock") {
    res.title = "7 seconds are up";
    res.ref = "The quarterback has 7 seconds to throw. The play is dead and the down is used.";
    if (us) res.tip = "With nobody rushing there are more defenders in coverage. Take the short, open throw.";
  }

  const last = g.idx >= g.order.length - 1;
  const hand = us ? "The Visitors take over on their own 5." : "Rams ball on your own 5.";
  if (res.end === "safety") { res.title = us ? "Safety" : "Safety! 2 points for the Rams"; res.ref = "The ball was dead in the offense's own end zone. That is 2 points for the defense."; }
  if (res.end === "downs") res.ref += us ? " That was your last down." : " That was their last down.";
  if (res.first) res.ref += us ? " You crossed midfield: now you get 3 plays to score." : " They crossed midfield: they get 3 plays to score.";
  if (res.end === "td") res.button = us ? "Choose the extra point" : "Defend the extra point";
  else if (res.end) {
    res.button = last ? "Final score" : us ? "Play defense" : "Back to offense";
    if (!last) res.ref += ` ${hand}`;
  } else if (!xp && g.drive.down === downsIn(g.drive.phase) && downsIn(g.drive.phase) > 1) {
    res.ref += g.drive.phase === "mid"
      ? ` ${us ? "Last down to reach midfield." : "Last down for them."} In a real game a team can punt here: the other team starts on its own 5.`
      : ` ${us ? "Last play to score." : "Their last play to score."}`;
  }
}

// After the result card: the next play, the extra point, the other team's drive, or the end.
export function next(g) {
  if (g.mode !== "dead") return;
  const end = g.result.end, us = g.poss === "us";
  if (!end) return setupPlay(g);
  if (end === "td") {
    if (us) { g.mode = "xp"; return; }
    return chooseXp(g, g.score.them + 7 < g.score.us || g.rand() < 0.25 ? 2 : 1, true);
  }
  g.idx++;
  if (g.idx >= g.order.length) { g.mode = "over"; return; }
  startDrive(g);
}
// 1 point from the 5-yard line or 2 points from the 10. One play.
export function chooseXp(g, points, cpu = false) {
  if (!cpu && g.mode !== "xp") return;
  const n = points === 2 ? 2 : 1;
  g.drive = { los: FIELD.GOAL - (n === 2 ? 10 : 5), down: 1, phase: "xp", xp: n };
  setupPlay(g);
}

// The game's result, as it is shown and sent to the leaderboard.
export function summary(g) {
  const s = g.stats, { us, them } = g.score;
  return { us, them, result: us > them ? "win" : us < them ? "loss" : "tie", att: s.att, comp: s.comp, yds: s.yds, td: s.td, int: s.int, pulls: s.pulls, sacks: s.sacks, picks: s.picks, breakups: s.breakups };
}
