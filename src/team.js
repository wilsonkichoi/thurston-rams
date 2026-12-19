// The roster. Stored in R2 at team/roster.json, never in the code:
//   { players: [{ id, first, last, grade }], updatedBy, updatedAt }
// Coaches edit it on the site ("Roster" on the coach page). Only members can read it.

const KEY = "team/roster.json";
const MAX_PLAYERS = 40;
const json = { httpMetadata: { contentType: "application/json" } };
const text = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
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

// Replace the roster with what the coach sent: [{ id?, first, last, grade }].
// A player keeps their id (and so their page, bio and photo) when renamed.
// Returns { players, removed: [ids] }.
export async function saveRoster(env, by, input) {
  if (!Array.isArray(input)) return { error: "Expected a list of players" };
  if (input.length > MAX_PLAYERS) return { error: `At most ${MAX_PLAYERS} players` };
  const before = await readRoster(env);
  const known = new Set(before.map((p) => p.id));
  const used = new Set();
  const players = [];
  for (const row of input) {
    if (!row || typeof row !== "object") return { error: "Expected a list of players" };
    const first = text(row.first, 40), last = text(row.last, 40), grade = text(row.grade, 20);
    if (!first) return { error: "Every player needs a first name" };
    let id = known.has(row.id) && !used.has(row.id) ? row.id : "";
    if (!id) {
      const base = slug(`${first}-${last}`);
      id = base;
      for (let n = 2; used.has(id) || known.has(id); n++) id = `${base}-${n}`;
    }
    used.add(id);
    players.push({ id, first, last, grade });
  }
  await env.PHOTOS.put(KEY, JSON.stringify({ players, updatedBy: by, updatedAt: new Date().toISOString() }), json);
  return { players, removed: before.map((p) => p.id).filter((id) => !used.has(id)) };
}
