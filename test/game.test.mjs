// The flag football game: its rules and play engine (public/game/engine.js), who may load it,
// and the leaderboard (src/game.js). Run through test/site.test.mjs, or on its own:
//   node --test test/game.test.mjs
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import worker from "../src/index.js";
import { checkResult } from "../src/game.js";
import * as E from "../public/game/engine.js";
import { sharedCognito, makeEnv, browser, SAMPLE_ROSTER } from "./helpers.mjs";

let cognito;
before(async () => { cognito = await sharedCognito(); });

const NO_MOVES = () => ({ fire: 0, pump: 0, turbo: 0, dash: 0, freeze: 0, read: 0 });
const IDX = { C: 1, X: 2, Y: 3, Z: 4 };
// Run the live play to its end. each(g) is called every step and can throw the ball or steer.
const run = (g, each = () => {}) => { let n = 0; while (g.mode === "live" && n++ < 4000) { each(g); E.tick(g, E.STEP); } assert.notEqual(g.mode, "live", "the play ends"); };
// One offensive play with the defense set by hand and no special moves from the other team.
function onePlay({ seed = 5, look = { press: false, shade: 0 }, deep = true, rush = true, routes = {}, target = "X", at = 1, moves = false } = {}) {
  const g = E.createGame({ auto: false, seed });
  if (!moves) g.specials.them = NO_MOVES();
  E.setDefense(g, { deep, rush, rushX: 18, looks: [look, look, look] });
  for (const r of E.RECEIVERS) E.setRoute(g, r, routes[r] || (r === "C" ? "hitch" : "go"));
  return { g, go: (each) => { E.snap(g); let thrown = false; run(g, (g) => { if (target && !thrown && g.play.t >= at) thrown = E.throwTo(g, IDX[target]); each && each(g); }); return g; } };
}

// A simple player for whole games: reads the defense as the game teaches, throws on time, defends by chasing the ball.
function playGame(seed, { smart = true, moves = true } = {}) {
  const g = E.createGame({ auto: false, seed, roster: SAMPLE_ROSTER, qbId: SAMPLE_ROSTER[0].id }), R = E.rng(seed + 99);
  const AT = { hitch: 1.0, slant: 0.9, out: 0.85, in: 1.5, go: 1.0, corner: 1.3, post: 1.0, drag: 1.2 };
  let guard = 0;
  while (g.mode !== "over") {
    assert.ok(guard++ < 400, "the game ends");
    if (g.mode === "xp") { E.chooseXp(g, 1 + (seed & 1)); continue; }
    if (g.mode === "dead") { E.next(g); continue; }
    const us = g.poss === "us";
    let target = 1 + Math.floor(R() * 4), at = 0.8 + R() * 1.5;
    if (us) {
      for (const [k, role] of ["X", "Y", "Z"].entries()) {
        const good = smart ? E.goodRoutes(g.play.call.looks[k], g.play.call.deep) : E.ROUTE_IDS;
        E.setRoute(g, role, good[Math.floor(R() * good.length)]);
      }
      if (smart) { target = 2 + Math.floor(R() * 3); at = AT[g.routes[["C", "X", "Y", "Z"][target - 1]]]; }
      if (moves && R() < 0.3) E.useSpecial(g, "fire");
    } else { E.setRole(g, R() < 0.5 ? "safety" : "rush"); if (moves && R() < 0.3) E.useSpecial(g, "read"); }
    E.snap(g);
    run(g, (g) => {
      const P = g.play;
      if (us) { if (P.phase === "pocket" && P.t >= at) E.throwTo(g, target); if (moves && P.phase === "run") E.useSpecial(g, "turbo"); if (moves && P.t > 0.5) E.useSpecial(g, "pump"); }
      else {
        g.input.move = P.phase === "air" ? { ...P.ball.to } : P.phase === "run" ? { x: P.carrier.x, y: P.carrier.y } : g.role === "rush" ? { x: P.off[0].x, y: P.off[0].y } : null;
        if (moves && P.t > 0.4) { E.useSpecial(g, "freeze"); if (P.phase === "run") E.useSpecial(g, "dash"); }
      }
    });
  }
  return g;
}

test("the field and the numbers are NFL FLAG 5 on 5 as the league plays it", () => {
  // 30 by 70 yards with two 10-yard end zones, so 50 yards of field and midfield at its 25.
  assert.deepEqual([E.FIELD.W, E.FIELD.L, E.FIELD.OWN_GOAL, E.FIELD.L - E.FIELD.GOAL], [30, 70, 10, 10]);
  assert.equal(E.FIELD.MID, (E.FIELD.OWN_GOAL + E.FIELD.GOAL) / 2);
  assert.equal(E.FIELD.START - E.FIELD.OWN_GOAL, 5, "a drive starts on the offense's own 5");
  assert.deepEqual([E.RULES.RUSH, E.RULES.CLOCK, E.RULES.NO_RUN], [7, 7, 5]);
  assert.deepEqual([E.downsIn("mid"), E.downsIn("goal")], [4, 3]);
  assert.equal(E.spotName(15), "own 5");
  assert.equal(E.spotName(35), "midfield");
  assert.equal(E.spotName(52), "their 8");
  assert.deepEqual([29, 30, 34, 35, 54, 55, 59].map(E.inNoRunZone), [false, true, true, false, false, true, true]);
  const g = E.createGame({ auto: false, seed: 3 });
  assert.equal(g.play.off.length + g.play.def.length, 10, "5 on 5");
  const rusher = g.play.def.find((d) => d.role === "R");
  assert.equal(rusher.y - g.play.los, 7, "the rusher lines up 7 yards from the line of scrimmage");
});

test("downs: four to cross midfield, then three plays to score", () => {
  let d = E.newDrive();
  assert.deepEqual(d, { los: 15, down: 1, phase: "mid" });
  d = E.afterPlay(d, "down", 21).drive;
  assert.deepEqual(d, { los: 21, down: 2, phase: "mid" });
  d = E.afterPlay(d, "down", 21).drive; // incomplete: the down is used, the ball stays
  d = E.afterPlay(d, "down", 30).drive;
  assert.equal(d.down, 4);
  assert.deepEqual(E.afterPlay(d, "down", 34), { end: "downs" }, "short of midfield on 4th down");
  const over = E.afterPlay(d, "down", 37);
  assert.deepEqual(over, { drive: { los: 37, down: 1, phase: "goal" }, first: true });
  d = E.afterPlay(E.afterPlay(over.drive, "down", 45).drive, "down", 50).drive;
  assert.deepEqual(d, { los: 50, down: 3, phase: "goal" });
  assert.deepEqual(E.afterPlay(d, "down", 58), { end: "downs" }, "three plays after midfield, not four");
  assert.deepEqual(E.afterPlay(d, "td"), { end: "td" });
  assert.deepEqual(E.afterPlay(E.newDrive(), "int"), { end: "int" });
  assert.deepEqual(E.afterPlay(E.newDrive(), "down", 9), { end: "safety" }, "dead in your own end zone");
});

test("every route stays on the field, from every spot", () => {
  for (const los of [15, 34, 50, 55, 59]) for (const [x, side] of [[7, -1], [11.5, -1], [15, -1], [23, 1]]) for (const id of E.ROUTE_IDS) {
    const pts = E.routePath(x, los, side, id);
    for (const d of [0, 3, 8, 15, 30, 60]) {
      const [px, py] = E.posOnPath(pts, d);
      assert.ok(px >= 1 && px <= 29 && py >= los && py <= 69, `${id} from ${x},${los} at ${d}: ${px},${py}`);
    }
  }
  assert.deepEqual(E.posOnPath([[0, 0], [0, 6], [0, 5]], 99), [0, 5], "a hitch stops and stays");
  for (const id of E.CENTER_ROUTES) assert.ok(E.ROUTES[id]);
});

test("the coach's read is true: the routes it recommends get open, and the trap routes do not", () => {
  const times = []; for (let t = 0.6; t <= 2.21; t += 0.1) times.push(t);
  const sep = (role, id, look, deep, at) => onePlay({ look, deep, routes: { [role]: id }, target: role, at }).go().play.sep ?? 0;
  for (const role of ["X", "Y", "Z"]) for (const deep of [true, false]) for (const press of [true, false]) for (const shade of [-1, 0, 1]) {
    const look = { press, shade }, what = `${role} ${JSON.stringify(look)} deep ${deep}`;
    const good = E.goodRoutes(look, deep);
    assert.ok(good.length >= 2, what);
    for (const id of good) {
      const open = times.filter((t) => sep(role, id, look, deep, t) >= 2.4).length;
      assert.ok(open >= 3, `${id} should be open for a while against ${what} (open at ${open} of ${times.length} throw times)`);
    }
    // Up close takes away the hitch; backed off takes away the go.
    const trap = press ? "hitch" : "go";
    assert.ok(!good.includes(trap));
    for (const t of times.filter((t) => t >= 0.9)) assert.ok(sep(role, trap, look, deep, t) < 1.7, `${trap} should be covered against ${what} at ${t.toFixed(1)}`);
  }
});

test("a pass: caught and flag pulled, the ball is spotted there and the next down starts", () => {
  const { g, go } = onePlay({ look: { press: false, shade: 0 }, routes: { X: "hitch" }, target: "X", at: 1.0 });
  go();
  const r = g.result;
  assert.equal(r.kind, "down");
  assert.ok(r.yards >= 4 && r.yards < 20, `a hitch gains a few yards, got ${r.yards}`);
  assert.match(r.title, /catches it · \+\d+ yards?/);
  assert.deepEqual([g.stats.att, g.stats.comp, g.stats.yds], [1, 1, r.yards]);
  assert.equal(g.drive.los, 15 + r.yards);
  assert.equal(g.drive.down, r.first ? 1 : 2);
  E.next(g);
  assert.equal(g.mode, "call");
  assert.equal(g.play.los, g.drive.los);
});

test("the quarterback has 7 seconds, and a rusher who gets there pulls her flag", () => {
  const late = onePlay({ rush: false, target: null });
  late.go();
  assert.equal(late.g.result.kind, "clock");
  assert.ok(Math.abs(late.g.play.t - 7) < 0.05, "dead at 7 seconds");
  assert.deepEqual([late.g.drive.los, late.g.drive.down], [15, 2], "the down is used, the ball stays");

  const sack = onePlay({ rush: true, target: null });
  sack.go();
  assert.equal(sack.g.result.kind, "sack");
  assert.ok(sack.g.play.t > 2 && sack.g.play.t < 4, `the rusher needs about 3 seconds from 7 yards back, took ${sack.g.play.t.toFixed(1)}`);
  assert.equal(sack.g.drive.los, 11, "spotted where the quarterback was");
  assert.equal(sack.g.stats.sacked, 1);
  // Sacked again from there, she is in her own end zone: a safety, 2 points for the defense.
  E.next(sack.g); sack.g.specials.them = NO_MOVES(); E.setDefense(sack.g, { rush: true });
  E.snap(sack.g); run(sack.g);
  assert.equal(sack.g.result.end, "safety");
  assert.deepEqual(sack.g.score, { us: 0, them: 2 });
});

test("throwing into coverage is incomplete or intercepted, never a big gain", () => {
  const seen = { int: 0, incomplete: 0, down: 0, td: 0 };
  for (let seed = 1; seed <= 60; seed++) {
    const { g, go } = onePlay({ seed, look: { press: true, shade: 0 }, routes: { X: "hitch" }, target: "X", at: 1.3 });
    go();
    const kind = g.result.kind;
    seen[kind]++;
    if (kind === "incomplete") assert.match(g.result.tip, /defender was up close.*Try a/);
    if (kind === "int") { assert.equal(g.result.end, "int"); assert.equal(g.stats.int, 1); E.next(g); assert.equal(g.poss, "them", "an interception hands the ball over"); }
  }
  assert.equal(seen.td, 0);
  assert.ok(seen.int >= 8 && seen.incomplete >= 20 && seen.down <= 20, JSON.stringify(seen));
});

test("Auto QB throws by herself, and the routes you picked still decide the play", () => {
  // Routes the coach's read recommends against this look, then routes that run straight into it.
  const tally = (routes, look) => {
    let done = 0, bad = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const g = E.createGame({ seed });
      assert.equal(g.auto, true, "Auto QB is on unless you switch it off");
      g.specials.them = NO_MOVES();
      E.setDefense(g, { deep: true, rush: true, rushX: 18, looks: [look, look, look] });
      for (const r of E.RECEIVERS) E.setRoute(g, r, routes[r]);
      E.snap(g);
      run(g); // nobody throws for her
      assert.ok(g.play.target > 0, "she threw the ball herself");
      assert.notEqual(g.result.kind, "clock", "she does not hold the ball for 7 seconds");
      if (g.result.kind === "down" || g.result.kind === "td") done++;
      if (g.result.kind === "int") bad++;
    }
    return { done, bad };
  };
  const good = tally({ C: "drag", X: "hitch", Y: "hitch", Z: "hitch" }, { press: false, shade: 0 });
  const trap = tally({ C: "go", X: "hitch", Y: "hitch", Z: "hitch" }, { press: true, shade: 0 });
  assert.ok(good.done >= 34, `short routes against a backed-off defense are caught: ${JSON.stringify(good)}`);
  assert.ok(trap.done < good.done - 8, `the same routes against tight coverage are not: ${JSON.stringify(trap)}`);

  // Your own throw still works with Auto QB on, and switching it off leaves every throw to you.
  const g = E.createGame({ seed: 3 });
  g.specials.them = NO_MOVES();
  E.setDefense(g, { deep: true, rush: false, rushX: 18, looks: [{ press: true, shade: 0 }, { press: true, shade: 0 }, { press: true, shade: 0 }] });
  for (const r of E.RECEIVERS) E.setRoute(g, r, "go");
  E.snap(g);
  run(g, (g) => { if (g.play.phase === "pocket" && g.play.t >= 0.3) E.throwTo(g, IDX.Z); });
  assert.equal(g.play.target, IDX.Z);
  const h = E.createGame({ seed: 3 });
  E.setAuto(h, false);
  h.specials.them = NO_MOVES();
  E.setDefense(h, { deep: true, rush: false, rushX: 18, looks: [{ press: false, shade: 0 }, { press: false, shade: 0 }, { press: false, shade: 0 }] });
  E.snap(h); run(h);
  assert.equal(h.result.kind, "clock", "with Auto QB off, nobody throws for you");
});

test("the quarterback can be moved by hand behind the line (the arrow keys), but never across it", () => {
  const g = E.createGame({ auto: false, seed: 8 });
  g.specials.them = NO_MOVES();
  E.setDefense(g, { deep: true, rush: false, rushX: 18, looks: [{ press: false, shade: 0 }, { press: false, shade: 0 }, { press: false, shade: 0 }] });
  E.snap(g);
  const qb = g.play.off[0], los = g.play.los;
  g.input.qb = { x: 26, y: los + 12 }; // sent far up the field, to the right
  for (let n = 0; n < 150; n++) E.tick(g, E.STEP);
  assert.ok(qb.x > 20, "she ran to the right");
  assert.ok(qb.y <= los - 0.99, `she stops behind the line of scrimmage: ${qb.y} vs ${los}`);
  g.input.qb = null;
  const at = qb.x;
  for (let n = 0; n < 30; n++) E.tick(g, E.STEP);
  assert.ok(Math.abs(qb.x - at) < 0.05, "let go and she stands still");
  assert.ok(E.throwTo(g, IDX.C), "and she can throw from where she is");
});

test("touchdown is 6, then one extra-point play: 1 point from the 5 or 2 from the 10", () => {
  for (const points of [1, 2]) {
    const g = E.createGame({ auto: false, seed: 11 });
    g.specials.them = NO_MOVES();
    g.drive = { los: 56, down: 1, phase: "goal" };
    E.next(Object.assign(g, { mode: "dead", result: { end: null } })); // line up again from the 4
    g.specials.them = NO_MOVES();
    E.setDefense(g, { deep: false, rush: true, looks: [{ press: true, shade: 1 }, { press: true, shade: 1 }, { press: true, shade: 1 }] });
    E.setRoute(g, "X", "slant"); E.snap(g);
    run(g, (g) => { if (g.play.t >= 1.3) E.throwTo(g, IDX.X); });
    assert.equal(g.result.end, "td", g.result.title);
    assert.deepEqual(g.score, { us: 6, them: 0 });
    assert.equal(g.stats.td, 1);
    E.next(g);
    assert.equal(g.mode, "xp");
    E.chooseXp(g, points);
    assert.deepEqual([g.drive.phase, E.FIELD.GOAL - g.drive.los], ["xp", points === 2 ? 10 : 5]);
    E.snap(g); run(g); // no throw: sacked, no good
    assert.equal(g.result.end, "xp");
    assert.equal(g.result.good, false);
    assert.equal(g.score.us, 6);
    E.next(g);
    assert.equal(g.poss, "them", "then the other team's drive");
    assert.equal(g.drive.los, 15);
  }
});

test("on defense you choose safety or rusher, and your defender goes where you point", () => {
  const g = E.createGame({ auto: false, seed: 21 });
  g.idx = 1; g.result = { end: "downs" }; g.mode = "dead"; g.idx = 0; E.next(g);
  assert.equal(g.poss, "them");
  const you = () => g.play.def.find((d) => d.human);
  assert.equal(you().role, "S");
  assert.equal(you().y - g.play.los, 14);
  E.setRole(g, "rush");
  assert.equal(you().role, "R");
  assert.equal(you().y - g.play.los, 7, "even you start 7 yards back to rush");
  assert.equal(g.play.def.filter((d) => d.human).length, 1);
  g.specials.them = NO_MOVES();
  E.snap(g);
  const start = { x: you().x, y: you().y };
  g.input.move = { x: 3, y: start.y };
  for (let n = 0; n < 30 && g.mode === "live"; n++) E.tick(g, E.STEP);
  assert.ok(you().x < start.x - 1.5, "she runs toward the point");
  // Chasing the quarterback gets a sack or forces a throw.
  run(g, (g) => { const P = g.play; g.input.move = P.phase === "run" ? { x: P.carrier.x, y: P.carrier.y } : P.phase === "air" ? { ...P.ball.to } : { x: P.off[0].x, y: P.off[0].y }; });
  assert.ok(["sack", "incomplete", "int", "down", "td"].includes(g.result.kind));
});

test("whole games finish, 3 drives a side, and the result is one the leaderboard accepts", () => {
  const tally = { win: 0, loss: 0, tie: 0 };
  for (let seed = 1; seed <= 40; seed++) {
    const g = playGame(seed);
    const r = E.summary(g);
    tally[r.result]++;
    assert.equal(g.idx, 6, "six drives");
    const { breakups, result, ...body } = r;
    assert.ok(checkResult(body), `seed ${seed}: ${JSON.stringify(r)}`);
    for (const team of ["us", "them"]) for (const id of E.SPECIAL_IDS) assert.ok(g.specials[team][id] === 0 || g.specials[team][id] === 1, `${team} ${id}: once a game at most`);
  }
  assert.ok(tally.win >= 12 && tally.loss >= 4, `a careful player wins more than she loses, but not always: ${JSON.stringify(tally)}`);
  // Guessing loses: reading the defense is what wins.
  let wins = 0;
  for (let seed = 1; seed <= 40; seed++) if (E.summary(playGame(seed, { smart: false, moves: false })).result === "win") wins++;
  assert.ok(wins <= 12, `random routes and throws should mostly lose, won ${wins} of 40`);
});

test("the lineup comes from the roster: you play, the others rotate, and nobody is rated", () => {
  const roster = ["Ann", "Bea", "Cal", "Dee", "Eve", "Fay", "Gia"].map((first, i) => ({ id: first.toLowerCase(), first, last: "Zz", n: i === 0 ? 4 : null }));
  const g = E.createGame({ auto: false, seed: 2, roster, qbId: "cal" });
  assert.equal(g.lineup.length, 5);
  assert.equal(g.lineup[0].first, "Cal", "you are the quarterback");
  assert.equal(new Set(g.lineup.map((p) => p.id)).size, 5);
  assert.equal(g.lineup.find((p) => p.id === "ann")?.tag ?? "4", "4", "jersey number if she has one");
  assert.equal(g.lineup[0].tag, "CZ", "initials if not");
  const seen = new Set();
  for (let seed = 1; seed <= 12; seed++) for (const p of E.createGame({ auto: false, seed, roster, qbId: "cal" }).lineup) seen.add(p.id);
  assert.equal(seen.size, 7, "everyone gets on the field");
  assert.equal(E.createGame({ auto: false, seed: 1, roster: roster.slice(0, 2), qbId: "ann" }).lineup.length, 5, "a short roster is filled up");
  assert.equal(E.createGame({ auto: false, seed: 1 }).lineup[0].first, "You");
  // Left alone, everyone is average: nobody on the roster is rated in the code.
  for (const p of g.lineup) assert.deepEqual(p.a, { speed: 3, arm: 3, hands: 3, def: 3 });
});

test("abilities are dealt by chance for each game, add up the same for everyone, and are never the roster's", async () => {
  const totals = new Set(), seen = new Set();
  for (let seed = 1; seed <= 30; seed++) {
    const deal = E.dealAbilities(8, E.rng(seed));
    assert.equal(deal.length, 8);
    for (const a of deal) {
      assert.deepEqual(Object.keys(a), E.ABILITY_IDS);
      for (const k of E.ABILITY_IDS) assert.ok(Number.isInteger(a[k]) && a[k] >= 1 && a[k] <= 5);
      totals.add(a.speed + a.arm + a.hands + a.def);
      assert.equal(typeof E.abilityLabel(a), "string");
    }
    seen.add(JSON.stringify(deal[0]));
  }
  assert.deepEqual([...totals], [12], "nobody is better overall");
  assert.ok(seen.size > 8, "the same player gets different abilities from game to game");
  assert.equal(E.abilityLabel({ speed: 5, arm: 2, hands: 3, def: 2 }), "Speedster");
  assert.equal(E.abilityLabel({ speed: 3, arm: 3, hands: 3, def: 3 }), "All-rounder");
  // Nothing about abilities is stored or sent by the server, and the page deals them itself.
  for (const f of ["../src/game.js", "../src/team.js", "../src/index.js"]) assert.doesNotMatch(await readFile(new URL(f, import.meta.url), "utf8"), /dealAbilities|abilit/i, f);
  assert.match(await readFile(new URL("../public/game/main.js", import.meta.url), "utf8"), /E\.dealAbilities\(S\.roster\.length\)/);
  // Junk abilities from outside are ignored.
  const g = E.createGame({ auto: false, seed: 1, roster: [{ id: "a", first: "Ann", a: { speed: 99, arm: 3, hands: 3, def: 3 } }], qbId: "a" });
  assert.deepEqual(g.lineup[0].a, { speed: 3, arm: 3, hands: 3, def: 3 });
});

test("abilities change the play: speed gets her further, an arm throws faster, hands hold on, defense reaches further", () => {
  const team = (a) => ["Ann", "Bea", "Cal", "Dee", "Eve"].map((first, i) => ({ id: first.toLowerCase(), first, last: "Zz", n: i, a: { speed: 3, arm: 3, hands: 3, def: 3, ...a } }));
  const play = (a, { route = "go", at = 1.2, seed = 5, look = { press: false, shade: 0 } } = {}) => {
    const g = E.createGame({ auto: false, seed, roster: team(a), qbId: "ann" });
    g.specials.them = NO_MOVES();
    E.setDefense(g, { deep: true, rush: false, rushX: 18, looks: [look, look, look] });
    for (const r of E.RECEIVERS) E.setRoute(g, r, r === "C" ? "hitch" : route);
    E.snap(g);
    return g;
  };
  // Speed: after one second of a Go route the fast receiver is further up the field.
  const yAt = (a) => { const g = play(a); for (let n = 0; n < 60; n++) E.tick(g, E.STEP); return g.play.off[2].y; };
  assert.ok(yAt({ speed: 5 }) > yAt({ speed: 3 }) + 0.4 && yAt({ speed: 3 }) > yAt({ speed: 1 }) + 0.4, `${yAt({ speed: 1 })} < ${yAt({ speed: 3 })} < ${yAt({ speed: 5 })}`);
  // Arm: the same throw gets there sooner.
  const flight = (a) => { const g = play(a); for (let n = 0; n < 72; n++) E.tick(g, E.STEP); E.throwTo(g, 2); return g.play.ball.T; };
  assert.ok(flight({ arm: 5 }) < flight({ arm: 3 }) && flight({ arm: 3 }) < flight({ arm: 1 }));
  // Hands: thrown into tight coverage many times, good hands catch more of them.
  const catches = (a) => { let n = 0; for (let seed = 1; seed <= 60; seed++) { const g = play(a, { route: "hitch", at: 1.3, seed, look: { press: true, shade: 0 } }); let thrown = false; run(g, (g) => { if (!thrown && g.play.t >= 1.3) thrown = E.throwTo(g, 2); }); if (g.result.kind === "down" || g.result.kind === "td") n++; } return n; };
  const [poor, sure] = [catches({ hands: 1 }), catches({ hands: 5 })];
  assert.ok(sure > poor + 5, `hands 1 caught ${poor} of 60, hands 5 caught ${sure}`);
  // Defense: your defenders reach further for the flag. The Visitors stay average whatever your team has.
  const onD = (a) => { const g = play(a); g.result = { end: "downs" }; g.mode = "dead"; E.next(g); return g; };
  const d5 = onD({ def: 5 }), d1 = onD({ def: 1 });
  assert.equal(d5.poss, "them");
  for (const d of d5.play.def) assert.equal(d.ab.def, 5);
  for (const o of d5.play.off) assert.deepEqual(o.ab, { speed: 3, arm: 3, hands: 3, def: 3 });
  for (const d of play({ speed: 5 }).play.def) assert.deepEqual(d.ab, { speed: 3, arm: 3, hands: 3, def: 3 }, "the Visitors' defense is average");
  assert.ok(d5 && d1);
});

test("you pick your five, and substitute between plays: off the bench, or two players swapping spots", () => {
  const roster = ["Ann", "Bea", "Cal", "Dee", "Eve", "Fay", "Gia"].map((first, i) => ({ id: first.toLowerCase(), first, last: "Zz", n: i, a: { speed: 1 + (i % 5), arm: 3, hands: 3, def: 3 } }));
  const g = E.createGame({ auto: false, seed: 3, roster, qbId: "cal", five: ["cal", "gia", "ann", "fay", "bea"] });
  const ids = () => g.lineup.map((p) => p.id);
  assert.deepEqual(ids(), ["cal", "gia", "ann", "fay", "bea"], "the five you picked, in your order");
  assert.deepEqual(E.bench(g).map((p) => p.id), ["dee", "eve"]);
  // Off the bench.
  assert.equal(E.substitute(g, 2, "eve"), true);
  assert.deepEqual(ids(), ["cal", "gia", "eve", "fay", "bea"]);
  assert.equal(g.play.off[2].ab.speed, 5, "she brings her own abilities to that spot");
  assert.deepEqual(E.bench(g).map((p) => p.id), ["ann", "dee"]);
  // Two on the field swap spots, the quarterback too.
  assert.equal(E.substitute(g, 0, "bea"), true);
  assert.deepEqual(ids(), ["bea", "gia", "eve", "fay", "cal"]);
  assert.equal(E.swapSpots(g, 1, 3), true);
  assert.deepEqual(ids(), ["bea", "fay", "eve", "gia", "cal"]);
  assert.equal(E.substitute(g, 1, "nobody"), false);
  assert.equal(E.substitute(g, 1, "fay"), false, "already there");
  // Not while the play is running.
  E.snap(g);
  assert.equal(E.substitute(g, 1, "ann"), false);
  assert.equal(E.swapSpots(g, 1, 2), false);
  // Your five stay as you left them, drive after drive, and on defense too.
  let guard = 0;
  while (g.mode !== "over" && guard++ < 400) {
    if (g.mode === "xp") { E.chooseXp(g, 1); continue; }
    if (g.mode === "dead") { E.next(g); continue; }
    assert.deepEqual(ids(), ["bea", "fay", "eve", "gia", "cal"]);
    if (g.poss === "them") { assert.equal(g.play.def.find((d) => d.human).name, "Bea"); assert.equal(g.play.def.find((d) => d.cover === 2 && d.role === "CB").ab.speed, 5); }
    E.snap(g); run(g, (g) => { if (g.poss === "us" && g.play.phase === "pocket" && g.play.t > 1.1) E.throwTo(g, 2); });
  }
  assert.equal(g.mode, "over");
  // A substitution on defense: the new player's name and abilities are on the field at once.
  const d = E.createGame({ auto: false, seed: 3, roster, qbId: "cal", five: ["cal", "gia", "ann", "fay", "bea"] });
  E.practiceDrive(d, "them");
  assert.equal(E.substitute(d, 3, "eve"), true);
  assert.equal(d.play.def.find((x) => x.cover === 3 && x.role === "CB").name, "Eve");
  // Without a pick of your own the five still rotate by chance, drive by drive.
  const auto = new Set();
  for (let seed = 1; seed <= 12; seed++) for (const p of E.createGame({ auto: false, seed, roster, qbId: "cal" }).lineup) auto.add(p.id);
  assert.equal(auto.size, 7);
});

test("the practice (Show me how) lines up a fresh drive for either side without touching the score", () => {
  const g = E.createGame({ auto: false, seed: 7 });
  E.practiceDrive(g, "them");
  assert.deepEqual([g.poss, g.mode, g.drive.los, g.drive.down], ["them", "call", E.FIELD.START, 1]);
  E.practiceDrive(g, "us");
  assert.deepEqual([g.poss, g.mode, g.drive.los], ["us", "call", E.FIELD.START]);
  // The first practice play: the route Coach asks for gets open against the look he sets, every time.
  for (let seed = 1; seed <= 10; seed++) {
    const p = E.createGame({ auto: false, seed });
    p.specials.them = NO_MOVES();
    E.practiceDrive(p, "us");
    const press = { press: true, shade: 0 };
    E.setDefense(p, { deep: false, rush: true, rushX: 18, looks: [{ press: true, shade: 1 }, press, press] });
    assert.ok(E.goodRoutes({ press: true, shade: 1 }, false).includes("in"));
    E.setRoute(p, "X", "in");
    E.snap(p);
    let thrown = false;
    run(p, (p) => { if (!thrown && p.play.t >= 1.5) thrown = E.throwTo(p, 2); });
    assert.equal(p.result.kind, "down", `seed ${seed}`);
    assert.ok(p.result.yards >= 6);
    assert.deepEqual(p.score, { us: 0, them: 0 });
  }
});

test("special moves: three for offense, three for defense, each once a game", () => {
  assert.deepEqual(E.SPECIAL_IDS.filter((id) => E.SPECIALS[id].side === "o"), ["fire", "pump", "turbo"]);
  assert.deepEqual(E.SPECIAL_IDS.filter((id) => E.SPECIALS[id].side === "d"), ["dash", "freeze", "read"]);
  const g = E.createGame({ auto: false, seed: 4 });
  assert.deepEqual(g.specials.us, g.specials.them, "the Visitors get the same six");
  for (const id of E.SPECIAL_IDS) assert.equal(g.specials.us[id], 1);
  // Defense moves can't be used with the ball, and offense moves only at their moment.
  for (const id of ["dash", "freeze", "read", "pump", "turbo"]) assert.equal(E.useSpecial(g, id), false, id);
  assert.equal(E.useSpecial(g, "fire"), true);
  assert.equal(g.specials.us.fire, 1, "Fire Pass is only spent when the ball is thrown");
  assert.equal(E.useSpecial(g, "fire"), true);
  assert.equal(g.play.armed.fire, false, "and can be switched off again");
});

test("Fire Pass can't be intercepted or knocked down; Pump Fake freezes the coverage; Turbo outruns it", () => {
  // Thrown at a blanketed receiver, a normal pass is usually lost (see above). A Fire Pass is always caught.
  for (let seed = 1; seed <= 25; seed++) {
    const { g, go } = onePlay({ seed, look: { press: true, shade: 0 }, routes: { X: "hitch" }, target: "X", at: 1.3 });
    E.useSpecial(g, "fire");
    go();
    assert.ok(["down", "td"].includes(g.result.kind), `seed ${seed}: ${g.result.kind}`);
    assert.equal(g.specials.us.fire, 0);
    assert.equal(E.canUse(g, "fire"), false);
  }
  // Pump Fake: the man on her stands still for a moment, so even the covered hitch comes open.
  const plain = onePlay({ look: { press: true, shade: 0 }, routes: { X: "hitch" }, target: "X", at: 1.0 }).go().play.sep;
  const faked = onePlay({ look: { press: true, shade: 0 }, routes: { X: "hitch" }, target: "X", at: 1.0 });
  E.snap(faked.g);
  let done = false, thrown = false;
  run(faked.g, (g) => { if (!done && g.play.t >= 0.3) done = E.useSpecial(g, "pump"); if (!thrown && g.play.t >= 1.0) thrown = E.throwTo(g, IDX.X); });
  assert.ok(faked.g.play.sep > plain + 1, `covered ${plain.toFixed(1)} yards without the fake, ${faked.g.play.sep.toFixed(1)} with it`);
  assert.equal(faked.g.specials.us.pump, 0);
  // Turbo: same play, same catch (a slant with the defender trailing), more yards after it.
  const yards = (turbo) => { let sum = 0; for (let seed = 1; seed <= 20; seed++) { const { g, go } = onePlay({ seed, look: { press: true, shade: 1 }, deep: false, routes: { X: "slant" }, target: "X", at: 0.9 }); go((g) => { if (turbo && g.play.phase === "run") E.useSpecial(g, "turbo"); }); sum += g.result.kind === "td" ? 45 : g.result.yards; } return sum / 20; };
  assert.ok(yards(true) > yards(false) + 1.5, `${yards(false)} yards a catch without Turbo, ${yards(true)} with it`);
});

test("Freeze stops their receivers, Eagle Eye shows the target, Flag Dash closes the gap", () => {
  const defense = (seed) => { const g = E.createGame({ auto: false, seed }); g.result = { end: "downs" }; g.mode = "dead"; E.next(g); g.specials.them = NO_MOVES(); return g; };
  // Freeze
  let g = defense(8);
  E.snap(g);
  for (let n = 0; n < 30; n++) E.tick(g, E.STEP);
  assert.equal(E.useSpecial(g, "freeze"), true);
  const at = g.play.off.slice(1).map((o) => [o.x, o.y]);
  for (let n = 0; n < 50 && g.play.phase === "pocket"; n++) E.tick(g, E.STEP);
  if (g.play.phase === "pocket") assert.deepEqual(g.play.off.slice(1).map((o) => [o.x, o.y]), at, "nobody moved for most of a second");
  assert.equal(E.useSpecial(g, "freeze"), false, "once a game");
  // Eagle Eye: the receiver it marks is the one the ball goes to.
  let shown = 0;
  for (let seed = 1; seed <= 25; seed++) {
    g = defense(seed);
    assert.equal(E.useSpecial(g, "read"), true, "can be called before the snap");
    E.snap(g);
    const marked = g.play.fx.read;
    assert.ok(marked >= 1 && marked <= 4);
    run(g);
    if (g.play.target > 0) { assert.equal(g.play.target, marked, `seed ${seed}`); shown++; }
  }
  assert.ok(shown >= 15);
  // Flag Dash: twice the reach and a sprint.
  g = defense(9);
  E.snap(g);
  const you = g.play.def.find((d) => d.human);
  for (let n = 0; n < 20; n++) E.tick(g, E.STEP);
  g.input.move = { x: you.x, y: you.y - 20 };
  const from = you.y;
  E.useSpecial(g, "dash");
  for (let n = 0; n < 30 && g.mode === "live"; n++) E.tick(g, E.STEP);
  assert.ok(from - you.y > 4.5, `half a second of dashing covers more than 4.5 yards, covered ${(from - you.y).toFixed(1)}`);
  assert.equal(g.specials.us.dash, 0);
});

test("special moves are superpowers: Turbo can't be stopped, Fire Pass flattens the coverage, Pump and Freeze last 2 seconds", () => {
  // Turbo: a defender standing right in her path does not get the flag. She bounces off and falls down.
  let stopped = 0, broke = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const { g, go } = onePlay({ seed, look: { press: true, shade: 1 }, deep: true, routes: { X: "slant" }, target: "X", at: 0.9 });
    let wall = false;
    go((g) => {
      const P = g.play;
      if (P.phase !== "run") return;
      E.useSpecial(g, "turbo");
      // Put the safety straight in front of her, every step, until Turbo runs out.
      if (P.tRun < 2.5 && !wall) { const s = P.def.find((d) => d.role === "S"); s.x = P.carrier.x; s.y = P.carrier.y + 0.5; wall = true; }
    });
    if (g.result.kind === "down" && g.result.how === "flag" && g.play.tRun < 2.9) stopped++;
    if (g.play.fx.knocked) broke++;
  }
  assert.equal(stopped, 0, "nobody pulls her flag while Turbo is on");
  assert.ok(broke >= 15, `defenders bounced off in ${broke} of 20 plays`);
  // Fire Pass: the defenders around the catch are knocked down, so she has room to run.
  const fired = onePlay({ seed: 3, look: { press: true, shade: 0 }, routes: { X: "hitch" }, target: "X", at: 1.3 });
  E.useSpecial(fired.g, "fire");
  let knocked = -1;
  fired.go((g) => { if (g.play.phase === "run" && knocked < 0) knocked = g.play.fx.knocked || 0; });
  assert.ok(knocked >= 1, "the blast knocked her defender down");
  // A Fire Pass flies further than a normal throw: this one would be too far without it.
  const far = onePlay({ seed: 2, look: { press: false, shade: 0 }, deep: false, rush: false, routes: { Z: "go" }, target: "Z", at: 3.2 });
  E.useSpecial(far.g, "fire");
  far.go();
  assert.notEqual(far.g.result.how, "long");
  assert.ok(far.g.play.ball.len > 24, `a throw of ${far.g.play.ball.len.toFixed(1)} yards`);
  // Pump Fake: everyone bites for 2 seconds, the rusher too.
  const pf = onePlay({ seed: 4, target: null });
  E.snap(pf.g);
  for (let n = 0; n < 12; n++) E.tick(pf.g, E.STEP);
  assert.equal(E.useSpecial(pf.g, "pump"), true);
  const rusher = pf.g.play.def.find((d) => d.role === "R"), from = [rusher.x, rusher.y];
  for (let n = 0; n < 110; n++) E.tick(pf.g, E.STEP);
  assert.deepEqual([rusher.x, rusher.y], from, "the rusher stood still for almost 2 seconds");
});

test("nobody throws the length of the field: a pass that is too far comes down short, and the Visitors don't try one", () => {
  // An average arm reaches 24 yards. Thrown later than that, the ball comes down short of her: incomplete.
  const deep = onePlay({ seed: 2, look: { press: false, shade: 0 }, deep: false, rush: false, routes: { Z: "go" }, target: "Z", at: 3.6 });
  deep.go();
  assert.equal(deep.g.result.kind, "incomplete");
  assert.equal(deep.g.result.how, "long");
  assert.ok(Math.abs(deep.g.play.ball.len - 24) < 0.01, `the ball flew ${deep.g.play.ball.len.toFixed(1)} yards`);
  assert.match(deep.g.result.ref, /Too far/);
  // The same throw a little sooner is in reach.
  const ok = onePlay({ seed: 2, look: { press: false, shade: 0 }, deep: false, rush: false, routes: { Z: "go" }, target: "Z", at: 2.2 });
  E.snap(ok.g);
  for (let n = 0; n < 90; n++) E.tick(ok.g, E.STEP);
  assert.equal(E.inRange(ok.g, IDX.Z), true);
  for (let n = 0; n < 180; n++) E.tick(ok.g, E.STEP);
  assert.equal(E.inRange(ok.g, IDX.Z), false, "by now she has run out of reach");
  // Not even a Fire Pass goes on for ever: a third further, and that is the longest ball in the game.
  const fire = onePlay({ seed: 2, look: { press: false, shade: 0 }, deep: false, rush: false, routes: { Z: "go" }, target: "Z", at: 5.2 });
  E.useSpecial(fire.g, "fire");
  fire.go();
  assert.equal(fire.g.result.how, "long");
  assert.ok(Math.abs(fire.g.play.ball.len - 32) < 0.01, `the Fire Pass flew ${fire.g.play.ball.len.toFixed(1)} yards`);
  // A strong arm throws further than a weak one.
  const arm = (a) => { const g = E.createGame({ auto: false, seed: 2, roster: [{ id: "q", first: "Quinn", a: { speed: 3, arm: a, hands: 3, def: 3 } }], qbId: "q", five: ["q"] }); g.specials.them = NO_MOVES(); E.setDefense(g, { rush: false }); E.setRoute(g, "Z", "go"); E.snap(g); run(g, (g) => { if (g.play.phase === "pocket" && g.play.t >= 5.5) E.throwTo(g, IDX.Z); }); return g.play.ball.len; };
  assert.ok(arm(5) - arm(1) > 11, `an arm of 5 reaches ${arm(5).toFixed(0)} yards, an arm of 1 reaches ${arm(1).toFixed(0)}`);
  // Whole games: the Visitors' quarterback never throws past her reach, and no pass of theirs is caught further than that.
  let longest = 0, throws = 0, away = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const g = E.createGame({ auto: true, seed, roster: SAMPLE_ROSTER, qbId: SAMPLE_ROSTER[0].id });
    let guard = 0;
    while (g.mode !== "over") {
      assert.ok(guard++ < 400, "the game ends");
      if (g.mode === "xp") { E.chooseXp(g, 1); continue; }
      if (g.mode === "dead") { E.next(g); continue; }
      const them = g.poss === "them";
      E.snap(g);
      let seen = false;
      run(g, (g) => {
        const P = g.play;
        if (!them || P.phase !== "air" || seen) return;
        seen = true; throws++;
        if (P.ball.away) away++; else { longest = Math.max(longest, P.ball.len); assert.ok(P.ball.len <= (P.ball.fire ? 32 : 24) + 0.01, `seed ${seed}: a throw of ${P.ball.len.toFixed(1)} yards`); }
      });
      if (them && g.result.how === "long") assert.fail(`seed ${seed}: their quarterback threw one she could not reach`);
    }
  }
  assert.ok(throws > 300 && longest > 15, `${throws} throws, the longest ${longest.toFixed(1)} yards`);
});

test("with nobody to throw to, a quarterback on her own throws the ball away: a down is gone, but it can't be intercepted", () => {
  // The Safe plan's Auto QB will not throw into a crowd when the rusher gets to her.
  const g = E.createGame({ auto: true, seed: 3 });
  g.specials.them = NO_MOVES();
  E.setDefense(g, { deep: true, rush: true, rushX: 15, looks: [{ press: true, shade: 0 }, { press: true, shade: 0 }, { press: true, shade: 0 }] });
  E.setStyle(g, "safe");
  E.snap(g);
  // Put a defender on every receiver for the whole play.
  run(g, (g) => { const P = g.play; if (P.phase === "pocket") for (const d of P.def) if (d.cover) { d.x = P.off[d.cover].x; d.y = P.off[d.cover].y + 0.3; } if (P.phase === "pocket") { const s = P.def.find((d) => d.role === "S"); s.x = P.off[1].x; s.y = P.off[1].y + 0.3; } });
  assert.equal(g.result.kind, "incomplete");
  assert.equal(g.result.how, "away");
  assert.equal(g.result.title, "Thrown away");
  assert.equal(g.stats.int, 0);
  assert.equal(g.stats.att, 1, "it counts as a pass that was not caught");
  assert.equal(g.drive.down, 2, "the down is used");
  assert.equal(g.drive.los, E.FIELD.START, "the ball stays where it was");
});

test("Boost: a tap fills the team's bar and nothing else; the tap that fills it makes the whole team faster for a few seconds", () => {
  const TAPS = E.LEVELS.normal.taps;
  const g = E.createGame({ seed: 6 });
  g.specials.them = NO_MOVES();
  assert.equal(E.hustle(g), false, "nothing to boost before the snap");
  assert.equal(g.boost.bar, 0);
  E.practiceDrive(g, "them");
  E.setRole(g, "rush");
  E.snap(g);
  // Nobody steers. How far your rusher gets toward the quarterback: left alone, tapping (not yet enough to
  // fill the bar), and with the team boost on.
  const sprint = (tap, prep = () => {}, role = "rush") => {
    const h = E.createGame({ seed: 6 });
    h.specials.them = NO_MOVES();
    E.practiceDrive(h, "them"); E.setRole(h, role); prep(h); E.snap(h);
    const me = h.play.def.find((d) => d.human), mate = h.play.def.find((d) => d.role === "R"), from = me.y, mateFrom = mate.y;
    for (let n = 0; n < 50 && h.mode === "live"; n++) { if (tap && n % 6 === 0) E.hustle(h); E.tick(h, E.STEP); }
    return { me: from - me.y, mate: mateFrom - mate.y, h };
  };
  const full = (h) => { h.boost.bar = 1; h.boost.left = E.HUSTLE.secs; };
  const plain = sprint(false), tapping = sprint(true), boosted = sprint(false, full);
  assert.ok(plain.me > 2, `left alone she still rushes: ${plain.me.toFixed(2)} yards`);
  // One level: until the bar is full everybody plays at her normal speed, however fast you tap.
  assert.ok(Math.abs(tapping.me - plain.me) < 1e-9, `taps that have not filled the bar change nobody's speed: ${tapping.me.toFixed(2)} yards against ${plain.me.toFixed(2)}`);
  assert.ok(tapping.h.boost.bar > 0.3 && tapping.h.boost.bar < 1 && tapping.h.boost.left === 0, `but the bar is filling: ${tapping.h.boost.bar.toFixed(2)}`);
  assert.ok(boosted.me > plain.me * 1.2, `team boost: ${boosted.me.toFixed(2)} yards against ${plain.me.toFixed(2)}`);
  // The boost is for everybody. Here you are the safety and a teammate rushes.
  const mate = sprint(false, undefined, "safety").mate, mateTaps = sprint(true, undefined, "safety").mate, mateFull = sprint(false, full, "safety").mate;
  assert.ok(Math.abs(mateTaps - mate) < 1e-9, "a few taps do nothing for a teammate either");
  assert.ok(mateFull > mate * 1.2, `team boost: a teammate ${mateFull.toFixed(2)} yards against ${mate.toFixed(2)}`);
  // The bar: the taps fill it, and the tap that fills it starts the boost and says so.
  for (let n = 0; n < TAPS - 1; n++) assert.equal(E.hustle(g), true);
  assert.ok(g.boost.bar > 0.95 && g.boost.bar < 1 && g.boost.left === 0, `one tap short: ${g.boost.bar.toFixed(3)}`);
  assert.equal(g.events.some((e) => e.id === "boost"), false);
  E.hustle(g);
  assert.equal(g.boost.bar, 1);
  assert.equal(g.boost.left, E.HUSTLE.secs);
  assert.deepEqual(g.events.filter((e) => e.id === "boost"), [{ id: "boost", by: "us" }]);
  // While it is on, more taps don't add to the bar. It runs down with the play and ends at empty.
  E.hustle(g);
  for (let n = 0; n < 60 && g.mode === "live"; n++) E.tick(g, E.STEP);
  assert.ok(g.boost.left < E.HUSTLE.secs - 0.9 && g.boost.bar < 0.8, `a second in: ${g.boost.left.toFixed(2)} seconds left`);
  assert.equal(g.events.filter((e) => e.id === "boost").length, 1, "one boost, said once");
  // The boost belongs to the game, not the play: what is left goes on into the next play.
  g.boost.left = 2; g.boost.bar = 0.5;
  run(g, (g) => { g.boost.left = Math.max(g.boost.left, 1); });
  E.next(g);
  assert.ok(g.boost.left > 0.9 && g.mode === "call", "still boosted at the next snap");
  // The Visitors have no boost: on your offense it is your receivers and your runner who get faster.
  const off = (prep, tap) => { const { g } = onePlay({ seed: 4, routes: { X: "go" }, target: null }); prep(g); E.snap(g); for (let n = 0; n < 60; n++) { if (tap && n % 6 === 0) E.hustle(g); E.tick(g, E.STEP); } return { x: g.play.off[IDX.X].y, d: g.play.def.find((d) => d.role === "R").y }; };
  const still = off(() => {}), all = off(full), tapped = off(() => {}, true);
  assert.ok(all.x - still.x > 1.4, `with the team boost a receiver is a yard and a half further after one second: ${(all.x - still.x).toFixed(2)}`);
  assert.ok(Math.abs(tapped.x - still.x) < 1e-9, "taps that have not filled the bar don't speed up the routes");
  assert.ok(Math.abs(all.d - still.d) < 0.01 && Math.abs(tapped.d - still.d) < 0.01, "their rusher is no faster");
  // A pass thrown to a boosted receiver still comes down where she is, whether the boost runs out while
  // the ball is in the air or your taps set it off while she is on her route.
  for (const how of ["team", "taps"]) {
    const { g: p } = onePlay({ seed: 4, look: { press: true, shade: 0 }, deep: false, routes: { X: "go" }, target: null });
    if (how === "team") { p.boost.bar = 1; p.boost.left = 1.2; }
    E.snap(p);
    let land = null;
    run(p, (p) => { const P = p.play; if (how === "taps" && P.phase === "pocket") E.hustle(p); if (P.phase === "pocket" && P.t >= 1) E.throwTo(p, IDX.X); if (P.phase === "air") land = { to: P.ball.to, o: { x: P.off[IDX.X].x, y: P.off[IDX.X].y }, left: P.ball.T - P.ball.t }; });
    if (how === "taps") assert.equal(p.events.filter((e) => e.id === "boost").length, 1, "tapping through the play filled the bar");
    assert.ok(land && land.left < 0.03 && Math.hypot(land.to.x - land.o.x, land.to.y - land.o.y) < 0.3, `${how}: the ball and the receiver arrive together`);
  }
  // On defense the boost is more than speed: every one of your defenders reaches further for a flag.
  const pull = (on) => {
    const h = E.createGame({ seed: 6 });
    h.specials.them = NO_MOVES();
    E.practiceDrive(h, "them"); E.setRole(h, "rush"); E.snap(h);
    const P = h.play, me = P.def.find((d) => d.human), qb = P.off[0];
    for (const d of P.def) if (d !== me) { d.x = 1; d.y = 68; }
    if (on) full(h);
    me.x = qb.x; me.y = qb.y + 1.1; // a little further away than an average defender can reach
    E.tick(h, E.STEP);
    return h.result && h.result.kind;
  };
  assert.notEqual(pull(false), "sack", "out of reach without the boost");
  assert.equal(pull(true), "sack", "within reach with it");
});

// Whole games with nobody steering: your quarterback, your runner and your defender are on their own.
function handsOff(seed, tapEvery, level) {
  const g = E.createGame({ seed, roster: SAMPLE_ROSTER, qbId: SAMPLE_ROSTER[0].id, level });
  const st = { stops: 0, given: 0, plays: 0, gained: 0, mine: 0 };
  let guard = 0;
  while (g.mode !== "over") {
    assert.ok(guard++ < 400, "the game ends");
    if (g.mode === "xp") { E.chooseXp(g, 1); continue; }
    if (g.mode === "dead") { E.next(g); continue; }
    const us = g.poss === "us";
    E.snap(g);
    let n = 0;
    run(g, (g) => { if (tapEvery && n++ % tapEvery === 0) E.hustle(g); });
    if (us) { st.mine++; st.gained += g.result.yards || 0; } else { st.plays++; st.given += g.result.yards || 0; if (g.result.byYou) st.stops++; }
  }
  return { g, ...st };
}

// Sixty of those games, added up.
function sixty(tapEvery, level) {
  const t = { w: 0, l: 0, us: 0, them: 0, stops: 0, given: 0, plays: 0, gained: 0, mine: 0, comp: 0 };
  for (let seed = 1; seed <= 60; seed++) {
    const r = handsOff(seed, tapEvery, level), s = E.summary(r.g);
    t.us += s.us; t.them += s.them; t.comp += s.comp; if (s.us > s.them) t.w++; else if (s.us < s.them) t.l++;
    for (const k of ["stops", "given", "plays", "gained", "mine"]) t[k] += r[k];
  }
  return t;
}

test("your own player is on her own: she throws, runs, dodges and defends by herself, and tapping for the team boost is what makes the team better", () => {
  const idle = sixty(0), some = sixty(20), lots = sixty(8); // no taps, three a second, seven or eight a second
  // Left completely alone the team still plays football: passes are caught, points are scored, flags are pulled.
  assert.ok(idle.comp > 60 * 5 && idle.us > 60 * 5 && idle.stops > 60, `hands off: ${idle.comp} catches, ${idle.us} points, ${idle.stops} stops of your own in 60 games`);
  assert.ok(idle.w < idle.l, `but hands off you lose more than you win: ${idle.w} wins, ${idle.l} losses`);
  // The more you tap, the more often the boost comes and the better it goes, on both sides of the ball.
  assert.ok(some.w > idle.w + 6 && lots.w > some.w + 4, `wins in 60 games: ${idle.w} hands off, ${some.w} tapping, ${lots.w} tapping fast`);
  assert.ok(lots.gained / lots.mine > idle.gained / idle.mine + 1.5, `offense, yards a play: ${(idle.gained / idle.mine).toFixed(1)} hands off, ${(lots.gained / lots.mine).toFixed(1)} tapping fast`);
  assert.ok(lots.given / lots.plays < idle.given / idle.plays - 0.5, `defense, yards a play: ${(idle.given / idle.plays).toFixed(1)} hands off, ${(lots.given / lots.plays).toFixed(1)} tapping fast`);
  assert.ok(lots.l > 0, "and even tapping fast you can still lose");
});

test("levels: Easy, Normal and Hard change the Visitors and how fast the boost bar fills, and nothing about your own players", () => {
  assert.deepEqual(E.LEVEL_IDS, ["easy", "normal", "hard"]);
  // Normal is the game as it was: the Visitors are all average. Easy is below that in everything, Hard above.
  for (const k of E.ABILITY_IDS) {
    assert.equal(E.LEVELS.normal.them[k], 3);
    assert.ok(E.LEVELS.easy.them[k] < 3 && E.LEVELS.easy.them[k] >= 1 && E.LEVELS.hard.them[k] > 3 && E.LEVELS.hard.them[k] <= 5, k);
  }
  assert.ok(E.LEVELS.easy.taps < E.LEVELS.normal.taps && E.LEVELS.normal.taps < E.LEVELS.hard.taps, "the bar fills fastest on Easy");
  assert.equal(E.createGame({ seed: 2 }).level, "normal", "Normal unless you say so");
  assert.equal(E.createGame({ seed: 2, level: "nightmare" }).level, "normal", "a level that does not exist is Normal");
  for (const level of E.LEVEL_IDS) {
    const g = E.createGame({ seed: 2, level, roster: SAMPLE_ROSTER, qbId: SAMPLE_ROSTER[0].id });
    assert.equal(g.level, level);
    // Every Visitor has the level's abilities, with the ball and without it. Your own players keep theirs.
    for (const d of g.play.def) assert.deepEqual(d.ab, E.LEVELS[level].them);
    g.play.off.forEach((o) => assert.deepEqual(o.ab, g.lineup[o.i].a));
    E.practiceDrive(g, "them");
    for (const o of g.play.off) assert.deepEqual(o.ab, E.LEVELS[level].them);
    for (const d of g.play.def) assert.deepEqual(d.ab, g.lineup[d.li].a);
    // The bar takes exactly the level's number of taps.
    E.snap(g);
    for (let n = 1; n < E.LEVELS[level].taps; n++) E.hustle(g);
    assert.equal(g.boost.left, 0, `${level}: one tap short`);
    E.hustle(g);
    assert.equal(g.boost.left, E.HUSTLE.secs, `${level}: full after ${E.LEVELS[level].taps} taps`);
  }
  // The same player, tapping three times a second, on each level: Easy is won most often and Hard least,
  // and Hard can still be won.
  const easy = sixty(20, "easy"), normal = sixty(20, "normal"), hard = sixty(20, "hard");
  assert.ok(easy.w > normal.w + 5 && normal.w > hard.w + 8, `wins in 60 games: ${easy.w} on Easy, ${normal.w} on Normal, ${hard.w} on Hard`);
  assert.ok(easy.w >= 48, `Easy is won most of the time: ${easy.w} of 60`);
  assert.ok(hard.w >= 12 && hard.l > hard.w - 12, `Hard is hard, and can be won: ${hard.w} wins, ${hard.l} losses`);
  // Hands off, Hard is lost most of the time, and Easy is about even or better.
  const easy0 = sixty(0, "easy"), hard0 = sixty(0, "hard");
  assert.ok(easy0.w > easy0.l && hard0.l > hard0.w * 2, `hands off: Easy ${easy0.w} wins and ${easy0.l} losses, Hard ${hard0.w} and ${hard0.l}`);
});

test("your runner dodges by herself, and the team boost makes her faster", () => {
  // The same catch three ways. A Fire Pass knocks her own defender down, so the safety is the one in her way.
  const carry = (boost, straight = false) => {
    const { g } = onePlay({ seed: 5, look: { press: true, shade: 0 }, deep: true, routes: { X: "in" }, target: null });
    E.useSpecial(g, "fire");
    E.snap(g);
    let n = 0, at = null, far = 0, lean = 0;
    while (g.mode === "live" && n++ < 4000) {
      const P = g.play;
      if (P.phase === "pocket" && P.t >= 1) E.throwTo(g, IDX.X);
      if (P.phase === "run") {
        if (!at) { at = { t: P.t, y: P.carrier.y }; if (boost) { g.boost.bar = 1; g.boost.left = E.HUSTLE.secs; } } // the boost comes on as she catches it
        if (straight) g.input.steer = { x: P.carrier.x, y: P.carrier.y + 10 }; // held straight up the field, as the arrow keys can
        if (P.t - at.t <= 1) far = P.carrier.y - at.y;
        lean = Math.max(lean, Math.abs(P.carrier.vx));
      }
      E.tick(g, E.STEP);
    }
    return { far, lean, at, yards: g.result.yards };
  };
  const alone = carry(false), boosted = carry(true), held = carry(false, true);
  assert.ok(alone.at && alone.far > 3, `she runs up the field by herself: ${alone.far.toFixed(1)} yards in the first second`);
  assert.ok(alone.lean > 2 && held.lean < 0.5, `and leans away from the defender in front of her: ${alone.lean.toFixed(1)} yards a second sideways`);
  assert.ok(alone.yards > held.yards, `which gets her further than running straight at the safety: ${alone.yards} yards against ${held.yards}`);
  assert.ok(boosted.far > alone.far * 1.2 && boosted.yards > alone.yards, `team boost: ${boosted.far.toFixed(2)} yards in the first second against ${alone.far.toFixed(2)}, ${boosted.yards} in all against ${alone.yards}`);
});

test("pick a target before the snap: your quarterback throws to her as soon as she has made her cut, Auto QB or not, but never into a defender's hands", () => {
  const { g } = onePlay({ seed: 5, look: { press: true, shade: 0 }, deep: false, routes: { X: "slant", Z: "corner" }, target: null });
  assert.equal(E.setTarget(g, "Q"), false, "only a receiver");
  assert.equal(E.setTarget(g, "Z"), true);
  assert.equal(g.target, "Z");
  E.snap(g);
  let at = 0;
  run(g, (g) => { if (g.play.phase === "air" && !at) at = g.play.t; });
  assert.equal(g.play.target, IDX.Z, "the ball went to her");
  assert.ok(at > 1.5 && at < 2, `thrown when she made her cut, 8 yards up the field: ${at.toFixed(2)} seconds`);
  // The target stays for the next play, until you take it off. It can't be changed while the ball is live.
  E.next(g);
  assert.equal(g.target, "Z");
  E.snap(g);
  assert.equal(E.setTarget(g, null), false);
  // Your own throw still wins: tap another receiver first and the ball goes there.
  const mine = onePlay({ seed: 5, look: { press: true, shade: 0 }, deep: false, routes: { X: "slant", Z: "corner" }, target: "X", at: 0.9 });
  E.setTarget(mine.g, "Z");
  mine.go();
  assert.equal(mine.g.play.target, IDX.X);
  // With a rusher on top of her she gets it out to her target early, in a hurry.
  const rushed = onePlay({ seed: 5, look: { press: true, shade: 0 }, deep: false, routes: { Z: "corner" }, target: null });
  E.setTarget(rushed.g, "Z");
  E.snap(rushed.g);
  run(rushed.g, (g) => { const P = g.play, r = P.def.find((d) => d.role === "R"); if (P.phase === "pocket" && P.t > 0.8) { r.x = P.off[0].x + 2; r.y = P.off[0].y; } });
  assert.equal(rushed.g.play.target, IDX.Z);
  assert.equal(rushed.g.play.ball.hurried, true);
  // A defender all over her target: your quarterback does not force it. Without Auto QB she holds the ball for you.
  const smother = (g) => { const P = g.play; if (P.phase === "pocket") { const d = P.def.find((d) => d.cover === IDX.Z); d.x = P.off[IDX.Z].x; d.y = P.off[IDX.Z].y + 0.5; } };
  const covered = onePlay({ seed: 5, look: { press: true, shade: 0 }, deep: false, rush: false, routes: { Z: "hitch" }, target: null });
  E.setTarget(covered.g, "Z");
  E.snap(covered.g);
  run(covered.g, smother);
  assert.equal(covered.g.result.kind, "clock", "she held it, and the 7 seconds ran out");
  assert.equal(covered.g.stats.int, 0);
  // With Auto QB on she looks for somebody else.
  const other = onePlay({ seed: 5, look: { press: true, shade: 0 }, deep: false, rush: false, routes: { Z: "hitch" }, target: null });
  E.setTarget(other.g, "Z"); E.setAuto(other.g, true);
  E.snap(other.g);
  run(other.g, smother);
  assert.ok(other.g.play.ball && other.g.play.target !== IDX.Z, "the ball went to another receiver");
  // No target, Auto QB off: she waits for you.
  const wait = onePlay({ seed: 5, target: null });
  wait.go();
  assert.ok(["clock", "sack"].includes(wait.g.result.kind));
  // On defense there is nobody to pick.
  E.practiceDrive(wait.g, "them");
  assert.equal(E.setTarget(wait.g, "X"), false);
});

test("the team plan: Safe, Balanced or Bold sets the whole team with one tap, on offense and on defense", () => {
  assert.deepEqual(E.STYLE_IDS, ["safe", "balanced", "bold"]);
  for (const id of E.STYLE_IDS) {
    const st = E.STYLES[id];
    assert.ok(st.name && st.o && st.d, id);
    assert.deepEqual(Object.keys(st.routes), E.RECEIVERS);
    for (const r of E.RECEIVERS) assert.ok(E.ROUTES[st.routes[r]] && (r !== "C" || E.CENTER_ROUTES.includes(st.routes[r])), `${id}: ${r} runs a route she can run`);
  }
  const g = E.createGame({ auto: true, seed: 8 });
  assert.deepEqual(g.style, { o: "balanced", d: "balanced" });
  assert.deepEqual(g.routes, E.STYLES.balanced.routes, "a new game starts on the balanced plan");
  // Offense: the plan hands out all four routes, and you can still change one.
  assert.equal(E.setStyle(g, "loud"), false);
  assert.equal(E.setStyle(g, "bold"), true);
  assert.deepEqual(g.routes, E.STYLES.bold.routes);
  E.setRoute(g, "X", "hitch");
  assert.equal(g.routes.X, "hitch");
  assert.equal(g.style.o, "bold");
  assert.equal(g.style.d, "balanced", "the defense has its own plan");
  const stem = (id) => E.ROUTES[id].stem + (E.ROUTES[id].dir ? E.ROUTES[id].dir[1] * 10 : 0);
  const depth = (id) => E.RECEIVERS.reduce((sum, r) => sum + stem(E.STYLES[id].routes[r]), 0);
  assert.ok(depth("safe") < depth("balanced") && depth("balanced") < depth("bold"), "safe is the shortest set of routes and bold the deepest");
  E.snap(g);
  assert.equal(E.setStyle(g, "safe"), false, "not while the ball is live");
  // Over many drives with Auto QB: Safe is caught most often and almost never intercepted, Bold gains the most a play.
  const drives = (id) => {
    let ints = 0, att = 0, comp = 0, yds = 0, plays = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const g = E.createGame({ auto: true, seed });
      g.specials.them = NO_MOVES();
      for (let n = 0; n < 12; n++) {
        E.setStyle(g, id); E.snap(g); run(g);
        const r = g.result; plays++; yds += r.yards;
        if (r.kind === "int") ints++;
        if (r.kind !== "sack" && r.kind !== "clock") att++;
        if (r.kind === "down" || r.kind === "td") comp++;
        if (r.end) break;
        E.next(g);
      }
    }
    return { ints: ints / 150, comp: comp / att, ypp: yds / plays };
  };
  const safe = drives("safe"), bal = drives("balanced"), bold = drives("bold"), show = JSON.stringify({ safe, bal, bold });
  assert.ok(safe.comp > 0.9 && safe.comp > bal.comp && bal.comp > bold.comp, `safe is caught most often: ${show}`);
  assert.ok(safe.ints < 0.06 && safe.ints < bal.ints && bal.ints < bold.ints, `safe is intercepted least, bold most: ${show}`);
  assert.ok(bold.ypp > bal.ypp && bal.ypp > safe.ypp, `bold gains the most a play: ${show}`);
  // Defense: your teammates back off (safe) or play up close (bold); balanced leaves the call as it was.
  const d = E.createGame({ auto: false, seed: 9 });
  E.practiceDrive(d, "them");
  const called = d.play.call.looks.map((l) => l.press);
  const corners = () => d.play.def.filter((x) => x.role === "CB").map((x) => x.look.press);
  assert.deepEqual(corners(), called);
  E.setStyle(d, "safe");
  assert.deepEqual(corners(), [false, false, false]);
  assert.ok(d.play.def.filter((x) => x.role === "CB").every((x) => x.y - d.play.los === 7), "backed off: 7 yards deep");
  E.setStyle(d, "bold");
  assert.deepEqual(corners(), [true, true, true]);
  assert.ok(d.play.def.filter((x) => x.role === "CB").every((x) => x.y - d.play.los === 1.5), "up close: a yard and a half off");
  assert.deepEqual(d.style, { o: "balanced", d: "bold" });
  E.snap(d); run(d); E.next(d);
  if (d.poss === "them" && d.mode === "call") assert.deepEqual(corners(), [true, true, true], "the plan stays for the next play");
  E.practiceDrive(d, "them");
  E.setStyle(d, "balanced");
  assert.deepEqual(corners(), d.play.call.looks.map((l) => l.press));
});

test("the Visitors use their special moves too, and say so", () => {
  const used = new Set();
  for (let seed = 1; seed <= 30; seed++) {
    const g = E.createGame({ auto: false, seed });
    const log = [];
    const drain = () => { for (const e of g.events.splice(0)) log.push(e); };
    let guard = 0;
    while (g.mode !== "over" && guard++ < 400) {
      if (g.mode === "xp") { E.chooseXp(g, 1); continue; }
      if (g.mode === "dead") { E.next(g); continue; }
      E.snap(g);
      run(g, (g) => { if (g.poss === "us" && g.play.phase === "pocket" && g.play.t > 1.1) E.throwTo(g, 2); drain(); });
      drain();
    }
    const theirs = log.filter((e) => e.by === "them").map((e) => e.id);
    assert.equal(new Set(theirs).size, theirs.length, "each at most once a game");
    theirs.forEach((id) => used.add(id));
  }
  assert.deepEqual([...used].sort(), [...E.SPECIAL_IDS].sort(), "over many games they use all six");
});

// ---- Who may load the game, and the leaderboard ----
const invite = (env, list) => env.PHOTOS.put("access/members.json", JSON.stringify({ approved: list }));
const RESULT = { us: 14, them: 6, comp: 8, att: 11, yds: 90, td: 2, int: 1, pulls: 3, sacks: 0, picks: 1 };
const post = (b, body) => b.call("/api/game", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
// Let the next result in without waiting a minute.
const rewind = (env) => { const d = JSON.parse(env.PHOTOS.dump("game/scores.json")); for (const p of Object.values(d.players)) p.last = new Date(Date.now() - 120000).toISOString(); env.PHOTOS.put("game/scores.json", JSON.stringify(d)); };

test("anyone can load the game; the roster and the leaderboard stay with signed-in team members", async () => {
  const env = makeEnv();
  invite(env, { "parent@example.com": {}, "guest@example.com": { type: "guest" } });
  const visitor = browser(worker, env);
  for (const p of ["/play", "/play.html", "/play.js", "/game/engine.js", "/game/main.js", "/game/view.js", "/game/art.js", "/game/sound.js"]) {
    const r = await visitor.call(p);
    assert.equal(r.status, 200, p);
    assert.match(r.headers.get("content-security-policy"), /script-src 'self'/);
  }
  // Without signing in there is no roster and no leaderboard, and nothing can be saved.
  assert.equal((await visitor.call("/api/players")).status, 401);
  assert.equal((await visitor.call("/api/game")).status, 401);
  assert.equal((await post(visitor, RESULT)).status, 401);
  // Signed in at Cognito but not invited: the game, but still no roster or board.
  const stranger = browser(worker, env);
  stranger.jar.set("__Host-rams_id", await cognito.sign({ email: "stranger@example.com" }));
  assert.equal((await stranger.call("/game/engine.js")).status, 200);
  assert.equal((await stranger.call("/api/players")).status, 403);
  assert.equal((await stranger.call("/api/game")).status, 403);
  for (const who of ["parent@example.com", "guest@example.com", "coach@example.com"]) {
    const b = browser(worker, env);
    await b.signIn(cognito, who);
    assert.equal((await b.call("/api/game")).status, 200, who);
  }
  // Nothing about the team in the game's files: the public gets them now.
  for (const f of ["play.html", "play.js", "game/engine.js", "game/main.js", "game/view.js", "game/art.js", "game/sound.js"]) {
    const text = await readFile(new URL("../public/" + f, import.meta.url), "utf8");
    for (const p of SAMPLE_ROSTER) assert.doesNotMatch(text, new RegExp(`\\b${p.last}\\b`), f);
    assert.doesNotMatch(text, /@(?!example\.com)[a-z0-9-]+\.[a-z]{2,}/i, f);
  }
});

test("a visitor plays with made-up, ordinary names: no real roster, no codenames", async () => {
  const src = await readFile(new URL("../public/game/main.js", import.meta.url), "utf8");
  assert.match(src, /if \(S\.visitor\) \{\s*S\.roster = E\.madeUpRoster\(\)/, "a visitor never asks for the roster");
  for (let seed = 1; seed <= 20; seed++) {
    const team = E.madeUpRoster(8, E.rng(seed));
    assert.equal(team.length, 8);
    assert.equal(new Set(team.map((p) => p.first)).size, 8, "nobody's name twice");
    for (const p of team) {
      assert.match(p.first, /^[A-Z][a-z]+$/); assert.match(p.last, /^[A-Z][a-z]+$/);
      assert.ok(Number.isInteger(p.n) && p.n >= 1 && p.n <= 40);
    }
    const g = E.createGame({ auto: false, seed, roster: team, qbId: team[0].id });
    assert.equal(g.lineup[0].first, team[0].first, "she plays quarterback as the first made-up player");
  }
});

test("the roster tells a signed-in player which entry is hers, so she starts as quarterback", async () => {
  const env = makeEnv();
  env.PHOTOS.put("team/roster.json", JSON.stringify({ players: [{ ...SAMPLE_ROSTER[0], email: "sam@example.com" }, SAMPLE_ROSTER[1]] }));
  invite(env, { "sam@example.com": { type: "player" }, "parent@example.com": {} });
  const sam = browser(worker, env), parent = browser(worker, env);
  await sam.signIn(cognito, "sam@example.com"); await parent.signIn(cognito, "parent@example.com");
  const mine = (await (await sam.call("/api/players")).json()).roster;
  assert.deepEqual(mine.map((p) => !!p.you), [true, false]);
  assert.ok(!("email" in mine[0]), "her address still goes to coaches only");
  assert.ok((await (await parent.call("/api/players")).json()).roster.every((p) => !p.you));
});

test("leaderboard: wins first, then points difference, then completion rate; a name is the roster's or the start of the address", async () => {
  const env = makeEnv();
  env.PHOTOS.put("team/roster.json", JSON.stringify({ players: [{ ...SAMPLE_ROSTER[0], email: "sam@example.com" }, SAMPLE_ROSTER[1]] }));
  env.PHOTOS.put("players/pat-test.json", JSON.stringify({ editors: ["parent@example.com"] }));
  invite(env, { "sam@example.com": { type: "player" }, "parent@example.com": {}, "fan@example.com": {} });
  const b = {};
  for (const who of ["sam", "parent", "fan", "coach"]) { b[who] = browser(worker, env); await b[who].signIn(cognito, `${who}@example.com`); }
  assert.deepEqual(await (await b.sam.call("/api/game")).json(), { board: [], me: null });

  const first = await post(b.sam, RESULT);
  assert.equal(first.status, 200);
  const d = await first.json();
  assert.equal(d.saved, true);
  assert.deepEqual(d.board, [{ name: "Sam Zzsample", g: 1, w: 1, l: 0, t: 0, pf: 14, td: 2, diff: 8, pct: 73, you: true }]);
  assert.deepEqual([d.me.g, d.me.w, d.me.yds, d.me.pulls, d.me.place], [1, 1, 90, 3, 1]);
  assert.equal((await post(b.sam, RESULT)).status, 429, "one result a minute at most");

  // Same number of wins as Sam: the parent has the better points difference, the fan the worse completion rate.
  await post(b.parent, { ...RESULT, us: 20, them: 0, td: 3 });
  await post(b.fan, { ...RESULT, comp: 6 });
  await post(b.coach, { ...RESULT, us: 0, them: 13, td: 0 });
  rewind(env);
  await post(b.coach, { ...RESULT, us: 6, them: 6, td: 1 });
  const board = (await (await b.fan.call("/api/game")).json()).board;
  assert.deepEqual(board.map((r) => [r.name, `${r.w}-${r.l}-${r.t}`, r.diff, r.pct, r.you]), [
    ["parent", "1-0-0", 20, 73, false],
    ["Sam Zzsample", "1-0-0", 8, 73, false],
    ["fan", "1-0-0", 8, 55, true],
    ["coach", "0-1-1", -13, 73, false],
  ]);
  // The home page's board for people who are not signed in: the same rows in the same order, numbers only.
  for (const who of [browser(worker, env), (() => { const x = browser(worker, env); return x; })()]) {
    const r = await who.call("/api/board");
    assert.equal(r.status, 200);
    const text = await r.text(), pub = JSON.parse(text);
    assert.equal(pub.names, false);
    assert.deepEqual(pub.board.map((x) => [`${x.w}-${x.l}-${x.t}`, x.pf, x.td, x.diff, x.pct]), [["1-0-0", 20, 3, 20, 73], ["1-0-0", 14, 2, 8, 73], ["1-0-0", 14, 2, 8, 55], ["0-1-1", 6, 1, -13, 73]]);
    assert.deepEqual(Object.keys(pub.board[0]).sort(), ["diff", "g", "l", "pct", "pf", "t", "td", "w"], "nothing but numbers in a row");
    assert.doesNotMatch(text, /Sam|Pat|Zz|coach|parent|fan|@|"name"|you/i, "no names, no addresses, nothing that says who a row is");
  }
  const stranger = browser(worker, env);
  stranger.jar.set("__Host-rams_id", await cognito.sign({ email: "stranger@example.com" }));
  assert.doesNotMatch(await (await stranger.call("/api/board")).text(), /Sam|Pat|Zz|coach|parent|fan|@/i, "signed in but not invited: still no names");
  assert.equal((await browser(worker, env).call("/api/board", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(RESULT) })).status, 401, "nothing can be saved there");
  // A second win puts Sam on top whatever the difference, and her totals add up.
  rewind(env);
  const again = await (await post(b.sam, { ...RESULT, us: 7, them: 6, td: 1, yds: 40 })).json();
  assert.equal(again.board[0].name, "Sam Zzsample");
  assert.deepEqual([again.me.g, again.me.w, again.me.pf, again.me.pa, again.me.yds, again.me.att], [2, 2, 21, 12, 130, 22]);
  // No name or address is stored with the scores beyond the sign-in address that keys them.
  const stored = JSON.parse(env.PHOTOS.dump("game/scores.json"));
  assert.deepEqual(Object.keys(stored.players).sort(), ["coach@example.com", "fan@example.com", "parent@example.com", "sam@example.com"]);
  assert.doesNotMatch(JSON.stringify(Object.values(stored.players)), /Sam|Pat|Zz/);
  // Taken off the invite list: gone from the board at once.
  invite(env, { "sam@example.com": { type: "player" }, "parent@example.com": {} });
  assert.deepEqual((await (await b.sam.call("/api/game")).json()).board.map((r) => r.name), ["Sam Zzsample", "parent", "coach"]);
});

test("a guest's result is saved and shown like anyone else's; only someone who is not signed in is left out", async () => {
  const env = makeEnv();
  invite(env, { "parent@example.com": {}, "nana@example.com": { type: "guest", host: "parent@example.com" } });
  const nana = browser(worker, env), parent = browser(worker, env), visitor = browser(worker, env);
  await nana.signIn(cognito, "nana@example.com"); await parent.signIn(cognito, "parent@example.com");
  assert.equal((await nana.call("/game/main.js")).status, 200);
  assert.deepEqual(await (await nana.call("/api/game")).json(), { board: [], me: null });
  const saved = await post(nana, RESULT);
  assert.equal(saved.status, 200);
  const d = await saved.json();
  assert.deepEqual([d.saved, d.me.g, d.me.w, d.me.place], [true, 1, 1, 1]);
  assert.deepEqual(d.board.map((r) => [r.name, r.you]), [["nana", true]]);
  assert.deepEqual((await (await parent.call("/api/game")).json()).board.map((r) => [r.name, r.you]), [["nana", false]], "the others see her row");
  assert.equal((await (await visitor.call("/api/board")).json()).board.length, 1, "and she counts on the home page's board");
  assert.equal((await post(nana, RESULT)).status, 429, "one result a minute for a guest too");
  // Not signed in: nothing is saved.
  assert.equal((await post(visitor, RESULT)).status, 401);
  assert.deepEqual(Object.keys(JSON.parse(env.PHOTOS.dump("game/scores.json")).players), ["nana@example.com"]);
  // The pages no longer tell a guest that her results are not saved.
  for (const f of ["app.js", "game/main.js", "index.html"]) assert.doesNotMatch(await readFile(new URL("../public/" + f, import.meta.url), "utf8"), /results are not saved|canSave/, f);
});

const putName = (b, body, headers = {}) => b.call("/api/me", { method: "PUT", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const me = async (b) => (({ first, last, name, fallback }) => ({ first, last, name, fallback }))(await (await b.call("/api/me")).json());

test("everyone signed in can give themselves a first and last name for the board; without one it is the start of the address", async () => {
  const env = makeEnv();
  env.PHOTOS.put("team/roster.json", JSON.stringify({ players: [{ ...SAMPLE_ROSTER[0], email: "sam@example.com" }, SAMPLE_ROSTER[1]] }));
  invite(env, { "sam@example.com": { type: "player" }, "parent@example.com": {}, "nana.q@example.com": { type: "guest", host: "parent@example.com" } });
  const b = {};
  for (const who of ["sam", "parent", "nana.q", "coach"]) { b[who] = browser(worker, env); await b[who].signIn(cognito, `${who}@example.com`); }
  // Nobody has typed a name yet.
  assert.deepEqual(await me(b.sam), { first: "", last: "", name: "Sam Zzsample", fallback: "Sam Zzsample" });
  assert.deepEqual(await me(b["nana.q"]), { first: "", last: "", name: "nana.q", fallback: "nana.q" });
  assert.deepEqual(await me(b.coach), { first: "", last: "", name: "coach", fallback: "coach" });
  for (const who of ["sam", "parent", "nana.q", "coach"]) { await post(b[who], RESULT); }
  const names = async (who = "parent") => (await (await b[who].call("/api/game")).json()).board.map((r) => r.name).sort();
  assert.deepEqual(await names(), ["Sam Zzsample", "coach", "nana.q", "parent"]);

  // Each type sets their own: a guest, a parent, a coach and a player. First and last are both optional.
  const r = await putName(b["nana.q"], { first: "  Nana   ", last: "Zzguest" });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { first: "Nana", last: "Zzguest", name: "Nana Zzguest", fallback: "nana.q" });
  assert.equal((await putName(b.parent, { first: "Robin" })).status, 200);
  assert.equal((await putName(b.coach, { last: "Zzcoach" })).status, 200);
  assert.equal((await putName(b.sam, { first: "Sammy", last: "Z" })).status, 200);
  assert.deepEqual(await names(), ["Nana Zzguest", "Robin", "Sammy Z", "Zzcoach"]);
  assert.deepEqual(await me(b.parent), { first: "Robin", last: "", name: "Robin", fallback: "parent" });
  assert.deepEqual(JSON.parse(env.PHOTOS.dump("access/names.json")).names["nana.q@example.com"], { first: "Nana", last: "Zzguest" });
  // Both empty takes it off again: a player goes back to her roster name, anyone else to the start of the address.
  await putName(b.sam, { first: "", last: " " }); await putName(b.parent, {});
  assert.deepEqual(await names(), ["Nana Zzguest", "Sam Zzsample", "Zzcoach", "parent"]);
  assert.ok(!("sam@example.com" in JSON.parse(env.PHOTOS.dump("access/names.json")).names));

  // Long names are cut, odd characters and line breaks go, and markup stays plain text for the page to escape.
  const long = await (await putName(b.parent, { first: "x".repeat(90), last: "A\n\u202eB\u0000 <b>" })).json();
  assert.deepEqual([long.first.length, long.last], [40, "A B <b>"]);
  for (const f of ["app.js", "game/main.js"]) assert.match(await readFile(new URL("../public/" + f, import.meta.url), "utf8"), /esc\(r\.name\)/, f + " escapes a name before showing it");
  for (const body of [null, [], "Robin", { first: 5 }, { first: "Robin", last: { a: 1 } }]) assert.equal((await putName(b.parent, body)).status, 400, JSON.stringify(body));
  // A name is your own: a field naming somebody else is ignored.
  await putName(b.parent, { first: "Robin", last: "Zzparent", email: "coach@example.com", names: { "coach@example.com": { first: "Nope" } } });
  assert.deepEqual(await names(), ["Nana Zzguest", "Robin Zzparent", "Sam Zzsample", "Zzcoach"]);

  // Not for visitors, not for someone who is not on the list, and not from another site.
  assert.equal((await putName(browser(worker, env), { first: "Vee" })).status, 401);
  const stranger = browser(worker, env);
  stranger.jar.set("__Host-rams_id", await cognito.sign({ email: "stranger@example.com" }));
  assert.equal((await putName(stranger, { first: "Vee" })).status, 403);
  assert.equal((await putName(b.parent, { first: "Evil" }, { origin: "https://evil.example" })).status, 403);
  assert.ok(!("name" in (await (await stranger.call("/api/me")).json())), "nothing extra for someone who is not on the list");
  // The public board never carries a name, typed or not.
  assert.doesNotMatch(await (await browser(worker, env).call("/api/board")).text(), /Nana|Robin|Zz|Sam|coach|parent|@|"name"/i);
  // Nothing typed is stored with the scores.
  assert.doesNotMatch(env.PHOTOS.dump("game/scores.json"), /Nana|Robin|Zz/);

  // The parent is taken off the invite list: their guest goes with them, and so do both typed names.
  const save = await b.coach.call("/api/members", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ people: [{ email: "sam@example.com", type: "player", players: ["sam-sample"] }] }) });
  assert.equal(save.status, 200);
  assert.deepEqual(Object.keys(JSON.parse(env.PHOTOS.dump("access/names.json")).names), ["coach@example.com"]);
  assert.deepEqual(await names("sam"), ["Sam Zzsample", "Zzcoach"]);
});

test("only results a real game can produce are saved, and only from this site", async () => {
  const env = makeEnv();
  const b = browser(worker, env);
  await b.signIn(cognito, "coach@example.com");
  const bad = [null, [], "win", {}, { ...RESULT, us: 99 }, { ...RESULT, us: -1 }, { ...RESULT, us: 14.5 }, { ...RESULT, us: "14" }, { ...RESULT, td: 4, us: 24 },
    { ...RESULT, us: 30, td: 2 }, { ...RESULT, us: 3, td: 2 }, { ...RESULT, comp: 12 }, { ...RESULT, att: 60, comp: 60 }, { ...RESULT, yds: 400 }, { ...RESULT, int: 5 },
    { ...RESULT, pulls: 99 }, { ...RESULT, comp: 1 }, (({ picks, ...r }) => r)(RESULT)];
  for (const body of bad) assert.equal((await post(b, body)).status, 400, JSON.stringify(body));
  assert.equal((await b.call("/api/game", { method: "POST", body: "not json" })).status, 400);
  assert.equal((await b.call("/api/game", { method: "DELETE" })).status, 405);
  assert.equal((await b.call("/api/game", { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json" }, body: JSON.stringify(RESULT) })).status, 403);
  assert.equal(env.PHOTOS.dump("game/scores.json"), undefined, "nothing was written");
  // Extra fields are dropped, not stored.
  assert.equal((await post(b, { ...RESULT, name: "<b>me</b>", w: 50 })).status, 200);
  const mine = JSON.parse(env.PHOTOS.dump("game/scores.json")).players["coach@example.com"];
  assert.deepEqual([mine.w, mine.g, "name" in mine], [1, 1, false]);
});
