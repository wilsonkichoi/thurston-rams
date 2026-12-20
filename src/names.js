// The name a signed-in person goes by on the game's leaderboard.
// Stored in R2 at access/names.json: { names: { email: { first, last } } }
// It is optional, and anyone signed in and on the team's list may set their own: coach, parent,
// player or guest. Nobody can set someone else's. Only signed-in people on the list ever see it
// (/api/game); the public board (/api/board) has no names at all.
//
// What the board shows for a person, in this order:
//   1. the first and last name they typed here,
//   2. for a player with her own address on the roster, her name on the roster,
//   3. the part of their email address before the @.

const KEY = "access/names.json";
const MAX = 40;
const json = { httpMetadata: { contentType: "application/json" } };
// Typed text: no control or invisible direction characters, single spaces, at most 40 characters.
const text = (v) => (typeof v === "string" ? v : "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX).trim();
const join = (v) => (v ? [v.first, v.last].filter(Boolean).join(" ") : "");

export async function readNames(env) {
  const obj = env.PHOTOS && (await env.PHOTOS.get(KEY));
  if (!obj) return {};
  try {
    const n = (await obj.json()).names;
    return n && typeof n === "object" ? n : {};
  } catch {
    return {};
  }
}

// names: what readNames gave. roster: the roster, with each player's own address if she has one.
export function displayName(email, names, roster) {
  return join(names[email]) || join(roster.find((p) => p.email && p.email === email)) || email.split("@")[0];
}

// Save this person's own name: { first, last }, both optional. Both empty takes the name off again.
// "allowed" is a Set of every address on the team's list; names of people no longer on it are dropped.
export async function saveName(env, email, body, allowed) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Expected a first and a last name" };
  for (const k of ["first", "last"]) if (body[k] != null && typeof body[k] !== "string") return { error: "A name has to be text" };
  const first = text(body.first), last = text(body.last);
  const names = await readNames(env);
  if (first || last) names[email] = { first, last };
  else delete names[email];
  for (const e of Object.keys(names)) if (!allowed.has(e)) delete names[e];
  await env.PHOTOS.put(KEY, JSON.stringify({ names }), json);
  return { first, last, names };
}

// After an invite list change: forget the names of people who are no longer on the list.
export async function dropNames(env, allowed) {
  const names = await readNames(env);
  const gone = Object.keys(names).filter((e) => !allowed.has(e));
  if (!gone.length) return;
  for (const e of gone) delete names[e];
  await env.PHOTOS.put(KEY, JSON.stringify({ names }), json);
}
