// Leaderboard for the flag football game (public/play.html, public/game/).
// Stored in R2 at game/scores.json, one running total per signed-in address:
//   { players: { email: { g, w, l, t, pf, pa, comp, att, yds, td, int, pulls, sacks, picks, last } } }
// No names are stored. The board's names are put together on every read from the roster and the
// invite list, so a renamed or removed player, or someone taken off the invite list, is right at once.
// Guests can play, but, as everywhere else, can't add anything: their results are not saved.
//
// The game runs in the browser, so a result is whatever the browser sends. It is checked for
// values a real game can produce and taken at most once a minute per person. That is enough for a
// team's own board; it is not proof against a determined family member with developer tools.

import { readMembers, adminList, typeOf } from "./members.js";
import { readRoster } from "./team.js";

const KEY = "game/scores.json";
const MIN_GAP = 60 * 1000; // a whole game takes longer than this
const TOP = 25;
const json = { httpMetadata: { contentType: "application/json" } };
const noStore = { headers: { "cache-control": "no-store" } };

async function read(env) {
  const obj = await env.PHOTOS.get(KEY);
  if (!obj) return {};
  try {
    const p = (await obj.json()).players;
    return p && typeof p === "object" ? p : {};
  } catch {
    return {};
  }
}

// One finished game: { us, them, comp, att, yds, td, int, pulls, sacks, picks }.
// Three drives a side: at most 3 touchdowns with a 2-point try each, plus a safety on each of their drives.
export function checkResult(b) {
  const n = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (!b || typeof b !== "object") return null;
  const ok = n(b.us, 0, 30) && n(b.them, 0, 30) && n(b.att, 0, 24) && n(b.comp, 0, b.att) && n(b.yds, -60, 150) &&
    n(b.td, 0, 3) && n(b.int, 0, 6) && n(b.pulls, 0, 24) && n(b.sacks, 0, 24) && n(b.picks, 0, 6) &&
    b.us >= b.td * 6 && b.us <= b.td * 8 + 6 && b.comp >= b.td && b.int <= b.att - b.comp;
  if (!ok) return null;
  const { us, them, comp, att, yds, td, int, pulls, sacks, picks } = b;
  return { us, them, comp, att, yds, td, int, pulls, sacks, picks };
}

const pctOf = (r) => (r.att ? Math.round((100 * r.comp) / r.att) : 0);
// Most wins first. Level on wins: the better points difference, then the better completion rate, then fewer games.
const rank = (a, b) => b.w - a.w || (b.pf - b.pa) - (a.pf - a.pa) || pctOf(b) - pctOf(a) || a.g - b.g;

// One row's numbers, as the board shows them. No name and no address in here.
const numbers = (r) => ({ g: r.g, w: r.w, l: r.l, t: r.t, pf: r.pf, td: r.td || 0, diff: r.pf - r.pa, pct: pctOf(r) });
// Who counts: coaches and everyone invited who is not a guest.
const counted = (players, admins, members) => Object.entries(players).filter(([e]) => admins.includes(e) || (members.approved[e] && typeOf(members.approved[e]) !== "guest"));

// The board for the home page, for people who are not signed in as team members: the same rows and the same
// order, but numbers only. No names, nothing that says who a row is. Names are for signed-in team families.
const PUBLIC_TOP = 10;
export async function publicBoard(env) {
  const [admins, members, players] = await Promise.all([adminList(env), readMembers(env), read(env)]);
  const rows = counted(players, admins, members).sort((a, b) => rank(a[1], b[1])).slice(0, PUBLIC_TOP);
  return Response.json({ board: rows.map(([, r]) => numbers(r)), names: false }, { headers: { "cache-control": "private, max-age=60" } });
}

// infoOf(id) reads a player page's stored info (for its editors).
async function view(env, email, infoOf, players) {
  const [roster, admins, members] = await Promise.all([readRoster(env), adminList(env), readMembers(env)]);
  const rows = counted(players, admins, members);
  rows.sort((a, b) => rank(a[1], b[1]));
  const top = rows.slice(0, TOP);
  // Who is this? A player by her roster address, a coach, or a family by the player page they may edit.
  const own = new Map(roster.filter((p) => p.email).map((p) => [p.email, p]));
  let editors = null;
  const nameOf = async (e) => {
    const p = own.get(e);
    if (p) return `${p.first}${p.last ? ` ${p.last[0]}.` : ""}`;
    if (admins.includes(e)) return "Coach";
    editors ||= await Promise.all(roster.map(async (r) => [r, (await infoOf(r.id)).editors || []]));
    const kids = editors.filter(([, list]) => list.includes(e)).map(([r]) => r.first);
    return kids.length ? `${kids.slice(0, 2).join(" and ")}'s family` : "Rams family";
  };
  const board = [];
  for (const [e, r] of top) board.push({ name: await nameOf(e), ...numbers(r), you: e === email });
  const mine = players[email];
  return { board, me: mine ? { ...mine, pct: pctOf(mine), place: rows.findIndex(([e]) => e === email) + 1 } : null };
}

// GET: the board. POST: add one finished game to your own totals.
export async function handleGame(request, env, { email, guest, infoOf }) {
  const players = await read(env);
  if (request.method === "GET") return Response.json({ ...(await view(env, email, infoOf, players)), canSave: !guest }, noStore);
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (guest) return new Response("Guests can play, but their results aren't saved", { status: 403 });
  const r = checkResult(await request.json().catch(() => null));
  if (!r) return new Response("That doesn't look like a finished game", { status: 400 });
  const now = Date.now(), was = players[email] || { g: 0, w: 0, l: 0, t: 0, pf: 0, pa: 0, comp: 0, att: 0, yds: 0, td: 0, int: 0, pulls: 0, sacks: 0, picks: 0 };
  if (was.last && now - Date.parse(was.last) < MIN_GAP) return new Response("That was fast. A result is saved at most once a minute.", { status: 429 });
  const add = (k, v) => (was[k] = (was[k] || 0) + v);
  add("g", 1); add(r.us > r.them ? "w" : r.us < r.them ? "l" : "t", 1); add("pf", r.us); add("pa", r.them);
  for (const k of ["comp", "att", "yds", "td", "int", "pulls", "sacks", "picks"]) add(k, r[k]);
  was.last = new Date(now).toISOString();
  players[email] = was;
  await env.PHOTOS.put(KEY, JSON.stringify({ players }), json);
  return Response.json({ ...(await view(env, email, infoOf, players)), canSave: true, saved: true }, noStore);
}
