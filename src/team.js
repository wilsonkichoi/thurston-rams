// The roster. Stored in R2 at team/roster.json, never in the code:
//   { players: [{ id, first, last, grade, email? }], updatedBy, updatedAt }
// Coaches edit it on the site ("Roster" on the coach page). Only members can read it,
// and a player's email address (optional, for her own sign-in) is only ever sent to coaches.

import { cleanEmail } from "./members.js";

const KEY = "team/roster.json";
const MAX_PLAYERS = 40;
const json = { httpMetadata: { contentType: "application/json" } };
const text = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
// The team is 6th to 8th grade. Anything else, or nothing, is stored as no grade.
export const GRADES = ["6th grade", "7th grade", "8th grade"];
const gradeOf = (v) => GRADES.find((g) => g[0] === (/[678]/.exec(String(v ?? "")) || [])[0]) || "";
const slug = (s) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "player";

export async function readRoster(env) {
  const obj = env.PHOTOS && (await env.PHOTOS.get(KEY));
  if (!obj) return [];
  try {
    const p = (await obj.json()).players;
    return Array.isArray(p) ? p : [];
  } catch {
    return [];
  }
}

// Replace the roster with what the coach sent: [{ id?, first, last, grade, email? }].
// A player keeps their id (and so their page, bio and photo) when renamed.
// Returns { players, removed: [ids], before: [players as they were] }.
export async function saveRoster(env, by, input) {
  if (!Array.isArray(input)) return { error: "Expected a list of players" };
  if (input.length > MAX_PLAYERS) return { error: `At most ${MAX_PLAYERS} players` };
  const before = await readRoster(env);
  const known = new Set(before.map((p) => p.id));
  const used = new Set();
  const players = [];
  for (const row of input) {
    if (!row || typeof row !== "object") return { error: "Expected a list of players" };
    const first = text(row.first, 40), last = text(row.last, 40), grade = gradeOf(row.grade);
    if (!first) return { error: "Every player needs a first name" };
    const typed = text(row.email, 254), email = cleanEmail(typed);
    if (typed && !email) return { error: `"${typed.slice(0, 60)}" doesn't look like an email address` };
    let id = known.has(row.id) && !used.has(row.id) ? row.id : "";
    if (!id) {
      const base = slug(`${first}-${last}`);
      id = base;
      for (let n = 2; used.has(id) || known.has(id); n++) id = `${base}-${n}`;
    }
    used.add(id);
    players.push(email ? { id, first, last, grade, email } : { id, first, last, grade });
  }
  await env.PHOTOS.put(KEY, JSON.stringify({ players, updatedBy: by, updatedAt: new Date().toISOString() }), json);
  return { players, removed: before.map((p) => p.id).filter((id) => !used.has(id)), before };
}

// Take a player's email address off the roster when it is no longer allowed in
// (the coach removed it from the invite list). "allowed" is a Set of addresses.
export async function dropRosterEmails(env, by, allowed) {
  const players = await readRoster(env);
  if (!players.some((p) => p.email && !allowed.has(p.email))) return;
  const kept = players.map(({ email, ...p }) => (email && allowed.has(email) ? { ...p, email } : p));
  await env.PHOTOS.put(KEY, JSON.stringify({ players: kept, updatedBy: by, updatedAt: new Date().toISOString() }), json);
}
