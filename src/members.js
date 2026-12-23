// Who may see the Squad and Photos: people on the invite list.
// Signing in (Cognito) proves an email address. This list decides whether that address is in.
// Stored in R2 at access/members.json: { approved: { email: { by, at, type?, host? } } }
//   type  "parent" (the default), "player" (the address came from the roster: a player's own
//         sign-in) or "guest" (may look, may not add or change anything).
//   host  on a guest that a parent or a player invited: that person's address. Such a guest goes when the host goes.
// Coaches are always in and manage the list on the site ("Invite list"). Parents and players may invite guests.
// The coach list is stored in R2 at access/admins.json: { admins: [emails] }.
// ADMIN_EMAILS (optional, set as a secret in Cloudflare, comma separated) also counts:
// it is the way back in if the stored list is ever lost.

import { changeFile } from "./store.js";

const KEY = "access/members.json";
const ADMINS_KEY = "access/admins.json";
const MAX_ADMINS = 10;
const EMAIL_RE = /^[^@\s,;<>"']+@[^@\s,;<>"']+\.[^@\s,;<>"']+$/;
const MAX_APPROVED = 300;
export const MAX_GUESTS = 8; // per parent or player
const TYPES = ["parent", "player", "guest"];
// Entries saved before types existed are parents, or players if the roster added them.
export const typeOf = (v) => (v && TYPES.includes(v.type) ? v.type : v && v.player ? "player" : "parent");

export const cleanEmail = (e) => {
  const s = String(e || "").trim().toLowerCase();
  return s.length <= 254 && EMAIL_RE.test(s) ? s : null;
};

const json = { httpMetadata: { contentType: "application/json" } };
const envAdmins = (env) => (env.ADMIN_EMAILS || "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);

// Coaches kept in storage. If there is no stored list yet, it starts from ADMIN_EMAILS.
async function storedAdmins(env) {
  if (!env.PHOTOS) return [];
  const obj = await env.PHOTOS.get(ADMINS_KEY);
  if (obj) {
    try {
      const a = (await obj.json()).admins;
      return Array.isArray(a) ? a.map(cleanEmail).filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  const seed = envAdmins(env).map(cleanEmail).filter(Boolean);
  if (seed.length) await env.PHOTOS.put(ADMINS_KEY, JSON.stringify({ admins: seed }), json);
  return seed;
}

export const adminList = async (env) => [...new Set([...(await storedAdmins(env)), ...envAdmins(env)])];

async function parse(obj) {
  if (!obj) return { approved: {} };
  try {
    return { approved: (await obj.json()).approved || {} };
  } catch {
    return { approved: {} };
  }
}
export const readMembers = async (env) => (env.PHOTOS ? parse(await env.PHOTOS.get(KEY)) : { approved: {} });
// Every change to the invite list goes through here, so two changes at the same moment can't undo each other.
const changeMembers = (env, change) => changeFile(env, KEY, parse, change);

// What this signed-in person may do. type is "coach", "parent", "player", "guest" or "".
export async function roleOf(env, email) {
  if (!email) return { admin: false, member: false, type: "" };
  if ((await adminList(env)).includes(email)) return { admin: true, member: true, type: "coach" };
  const v = (await readMembers(env)).approved[email];
  return { admin: false, member: !!v, type: v ? typeOf(v) : "" };
}

// Guests leave with whoever invited them: drop every guest whose host is no longer a parent, a player or a coach.
function pruneGuests(approved, admins) {
  for (const [email, v] of Object.entries(approved)) {
    if (typeOf(v) !== "guest" || !v.host || admins.includes(v.host)) continue;
    if (!approved[v.host] || typeOf(approved[v.host]) === "guest") delete approved[email];
  }
}

// Coach changes: { invite: [emails], remove: [emails], coach: [emails], uncoach: [emails] }
// A coach can't take themselves off the coach list, so there is always at least one.
export async function updateMembers(env, by, body) {
  const list = (x) => (Array.isArray(x) ? x.map(cleanEmail).filter(Boolean).slice(0, 100) : []);
  const add = list(body.coach), drop = list(body.uncoach).filter((e) => e !== by);
  if (add.length || drop.length) {
    const admins = [...new Set([...(await storedAdmins(env)), ...add])].filter((e) => !drop.includes(e)).slice(0, MAX_ADMINS);
    await env.PHOTOS.put(ADMINS_KEY, JSON.stringify({ admins, updatedBy: by, updatedAt: new Date().toISOString() }), json);
  }
  const coaches = await adminList(env);
  return changeMembers(env, (m) => {
    for (const e of list(body.invite)) {
      if (!m.approved[e] && Object.keys(m.approved).length >= MAX_APPROVED) break;
      m.approved[e] ||= { by, at: new Date().toISOString() };
    }
    for (const e of list(body.remove)) delete m.approved[e];
    pruneGuests(m.approved, coaches);
    return { save: m, result: m };
  });
}

// Coach saves the whole list at once: [{ email, type }], type being "coach", "parent", "player"
// or "guest". Whoever is left out is removed. The coach who saves always stays a coach.
// "seen" is the list as the coach's page loaded it: a guest a parent added since then was never
// on the coach's screen, so leaving it out is not a removal and it stays. The other way round, someone
// the page had loaded who has been taken off the list since then stays off: a page left open must not
// bring them back. Those addresses are returned as "stale".
export async function setPeople(env, by, people, seen) {
  if (!Array.isArray(people)) return { error: "Expected a list of people" };
  const rows = new Map();
  for (const p of people) {
    const email = cleanEmail(p && p.email);
    if (!email) return { error: `"${String((p && p.email) || "").slice(0, 60)}" doesn't look like an email address` };
    const type = p.coach === true || p.type === "coach" ? "coach" : TYPES.includes(p.type) ? p.type : "parent";
    rows.set(email, rows.get(email) === "coach" ? "coach" : type);
  }
  if (rows.size > MAX_APPROVED) return { error: `At most ${MAX_APPROVED} people` };
  const now = new Date().toISOString(), shown = Array.isArray(seen) ? new Set(seen.map(cleanEmail)) : null;
  const saved = await changeMembers(env, async ({ approved: old }) => {
    const approved = {}, coaches = await adminList(env);
    const stale = [...rows.keys()].filter((e) => shown && shown.has(e) && !old[e] && !coaches.includes(e));
    const people = [...rows].filter(([e]) => !stale.includes(e));
    const admins = [...new Set([by, ...people.filter(([, type]) => type === "coach").map(([e]) => e)])].slice(0, MAX_ADMINS);
    for (const [email, type] of people) {
      const o = old[email], entry = { by: (o && o.by) || by, at: (o && o.at) || now };
      if (type !== "coach") entry.type = type;
      if (type === "guest" && o && typeOf(o) === "guest" && o.host) entry.host = o.host;
      approved[email] = entry;
    }
    if (shown) {
      for (const [email, o] of Object.entries(old)) if (!rows.has(email) && !shown.has(email) && typeOf(o) === "guest" && o.host) approved[email] = o;
    }
    pruneGuests(approved, [...admins, ...envAdmins(env)]);
    return { save: { approved }, result: { approved, admins, stale } };
  });
  await env.PHOTOS.put(ADMINS_KEY, JSON.stringify({ admins: saved.admins, updatedBy: by, updatedAt: now }), json);
  return { approved: saved.approved, stale: saved.stale };
}

// ---- Guests: a parent or a player (or a coach) lets someone look, for example a grandparent ----
const guestsOf = (m, host) => Object.entries(m.approved).filter(([, v]) => typeOf(v) === "guest" && v.host === host)
  .map(([email, v]) => ({ email, at: v.at })).sort((a, b) => a.email.localeCompare(b.email));

export const listGuests = async (env, host) => guestsOf(await readMembers(env), host);

export async function addGuest(env, host, raw) {
  const email = cleanEmail(raw);
  if (!email) return { error: "That doesn't look like an email address" };
  return changeMembers(env, async (m) => {
    const no = (error) => ({ result: { error } }), coaches = await adminList(env);
    // The host may have been taken off the list, or made a guest, a moment ago.
    if (!coaches.includes(host) && (!m.approved[host] || typeOf(m.approved[host]) === "guest")) return no("You can't add guests. Ask Coach.");
    if (m.approved[email] || coaches.includes(email)) return no("That address is already on the team's list");
    if (guestsOf(m, host).length >= MAX_GUESTS) return no(`You can have up to ${MAX_GUESTS} guests. Remove one first, or ask Coach.`);
    if (Object.keys(m.approved).length >= MAX_APPROVED) return no("The team's list is full. Ask Coach.");
    m.approved[email] = { by: host, at: new Date().toISOString(), type: "guest", host };
    return { save: m, result: { guests: guestsOf(m, host) } };
  });
}

// Only the person who invited a guest (or a coach, on the invite list) can remove them.
export async function removeGuest(env, host, raw) {
  const email = cleanEmail(raw);
  return changeMembers(env, (m) => {
    const v = email && m.approved[email];
    if (!v || typeOf(v) !== "guest" || v.host !== host) return { result: { error: "That isn't one of your guests" } };
    delete m.approved[email];
    return { save: m, result: { guests: guestsOf(m, host) } };
  });
}

// Roster changes. A player's new address is invited; one taken off the roster is removed again,
// but only if the roster is what put it on the list (an address the coach invited by hand stays).
// Returns { invited: [newly invited], removed: [taken off the list] }.
export async function syncPlayerEmails(env, by, add, drop) {
  return changeMembers(env, async (m) => {
    const now = new Date().toISOString(), invited = [], removed = [];
    let error;
    for (const e of drop) if (m.approved[e] && typeOf(m.approved[e]) === "player") { delete m.approved[e]; removed.push(e); }
    let changed = false;
    for (const e of new Set(add)) {
      // A guest whose address is now a player's becomes a player, so she can edit her page.
      if (m.approved[e] && typeOf(m.approved[e]) === "guest") { m.approved[e] = { by: m.approved[e].by, at: m.approved[e].at, type: "player" }; changed = true; }
      if (m.approved[e]) continue;
      if (Object.keys(m.approved).length >= MAX_APPROVED) { error = `The invite list is full (${MAX_APPROVED} people).`; break; }
      m.approved[e] = { by, at: now, type: "player" };
      invited.push(e);
    }
    if (removed.length) pruneGuests(m.approved, await adminList(env)); // a player's guests go with her
    return { save: changed || invited.length || removed.length ? m : undefined, result: { invited, removed, error } };
  });
}

export const membersView = async (m, env) => ({
  coaches: await adminList(env),
  fixedCoaches: envAdmins(env),
  invited: Object.entries(m.approved).map(([email, v]) => ({ email, at: v.at, type: typeOf(v), ...(typeOf(v) === "guest" && v.host ? { host: v.host } : {}) })).sort((a, b) => a.email.localeCompare(b.email)),
});
