// Who may see the Squad and Photos: coach invites only.
// Signing in (Cognito) proves an email address. This list decides whether that address is in.
// Stored in R2 at access/members.json: { approved: { email: { by, at, player? } } }
// "player" marks an address that came from the roster (a player's own sign-in).
// Coaches are always in and manage the list on the site ("Invite list").
// The coach list is stored in R2 at access/admins.json: { admins: [emails] }.
// ADMIN_EMAILS (optional, set as a secret in Cloudflare, comma separated) also counts:
// it is the way back in if the stored list is ever lost.

const KEY = "access/members.json";
const ADMINS_KEY = "access/admins.json";
const MAX_ADMINS = 10;
const EMAIL_RE = /^[^@\s,;<>"']+@[^@\s,;<>"']+\.[^@\s,;<>"']+$/;
const MAX_APPROVED = 300;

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

export async function readMembers(env) {
  if (!env.PHOTOS) return { approved: {} };
  const obj = await env.PHOTOS.get(KEY);
  if (!obj) return { approved: {} };
  try {
    return { approved: (await obj.json()).approved || {} };
  } catch {
    return { approved: {} };
  }
}

// What this signed-in person may do.
export async function roleOf(env, email) {
  if (!email) return { admin: false, member: false };
  if ((await adminList(env)).includes(email)) return { admin: true, member: true };
  return { admin: false, member: !!(await readMembers(env)).approved[email] };
}

// Coach changes: { invite: [emails], remove: [emails], coach: [emails], uncoach: [emails] }
// A coach can't take themselves off the coach list, so there is always at least one.
export async function updateMembers(env, by, body) {
  const m = await readMembers(env);
  const list = (x) => (Array.isArray(x) ? x.map(cleanEmail).filter(Boolean).slice(0, 100) : []);
  for (const e of list(body.invite)) {
    if (!m.approved[e] && Object.keys(m.approved).length >= MAX_APPROVED) break;
    m.approved[e] ||= { by, at: new Date().toISOString() };
  }
  for (const e of list(body.remove)) delete m.approved[e];
  await env.PHOTOS.put(KEY, JSON.stringify(m), json);
  const add = list(body.coach), drop = list(body.uncoach).filter((e) => e !== by);
  if (add.length || drop.length) {
    const admins = [...new Set([...(await storedAdmins(env)), ...add])].filter((e) => !drop.includes(e)).slice(0, MAX_ADMINS);
    await env.PHOTOS.put(ADMINS_KEY, JSON.stringify({ admins, updatedBy: by, updatedAt: new Date().toISOString() }), json);
  }
  return m;
}

// Coach saves the whole list at once: [{ email, coach }]. Whoever is left out is removed.
// The coach who saves always stays a coach. Returns the cleaned email addresses.
export async function setPeople(env, by, people) {
  if (!Array.isArray(people)) return { error: "Expected a list of people" };
  const rows = new Map();
  for (const p of people) {
    const email = cleanEmail(p && p.email);
    if (!email) return { error: `"${String((p && p.email) || "").slice(0, 60)}" doesn't look like an email address` };
    rows.set(email, !!p.coach || rows.get(email) === true);
  }
  if (rows.size > MAX_APPROVED) return { error: `At most ${MAX_APPROVED} people` };
  const old = (await readMembers(env)).approved, now = new Date().toISOString();
  const approved = {};
  for (const email of rows.keys()) approved[email] = old[email] || { by, at: now };
  const admins = [...new Set([by, ...[...rows].filter(([, coach]) => coach).map(([e]) => e)])].slice(0, MAX_ADMINS);
  await env.PHOTOS.put(KEY, JSON.stringify({ approved }), json);
  await env.PHOTOS.put(ADMINS_KEY, JSON.stringify({ admins, updatedBy: by, updatedAt: now }), json);
  return { emails: [...rows.keys()], approved };
}

// Roster changes. A player's new address is invited; one taken off the roster is removed again,
// but only if the roster is what put it on the list (an address the coach invited by hand stays).
// Returns { invited: [newly invited], removed: [taken off the list] }.
export async function syncPlayerEmails(env, by, add, drop) {
  const m = await readMembers(env), now = new Date().toISOString(), invited = [], removed = [];
  let error;
  for (const e of drop) if (m.approved[e] && m.approved[e].player) { delete m.approved[e]; removed.push(e); }
  for (const e of new Set(add)) {
    if (m.approved[e]) continue;
    if (Object.keys(m.approved).length >= MAX_APPROVED) { error = `The invite list is full (${MAX_APPROVED} people).`; break; }
    m.approved[e] = { by, at: now, player: true };
    invited.push(e);
  }
  if (invited.length || removed.length) await env.PHOTOS.put(KEY, JSON.stringify(m), json);
  return { invited, removed, error };
}

export const membersView = async (m, env) => ({
  coaches: await adminList(env),
  fixedCoaches: envAdmins(env),
  invited: Object.entries(m.approved).map(([email, v]) => ({ email, at: v.at })).sort((a, b) => a.email.localeCompare(b.email)),
});
