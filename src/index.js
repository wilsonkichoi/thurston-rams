// Rams team site Worker.
// Every request runs through this code first.
//
// Public (no sign-in): the pages, the schedule, the logo, and questions to the team helper.
// Members only: the Squad (roster, player pages) and Photos, plus changing the helper's notes.
//   "Member" = signed in through Amazon Cognito (src/auth.js) AND on the invite
//   list (src/members.js), or a coach. Nothing private is in ./public or anywhere in the code.
//   Members have a type: coach, parent, player or guest. A guest may look, play the game for the
//   leaderboard and set their own leaderboard name, and nothing else.
//   A parent or a player may invite guests (/api/guests).
//
// Storage (R2 bucket bound as PHOTOS):
//   album/<time>-<rand>.jpg   season photos (any member can add)
//   players/<id>.jpg          one photo per player
//   players/<id>.json         { nick, n, bio, editors: [emails], updatedBy, updatedAt }
//   access/members.json       invited email addresses
//   access/admins.json        coaches
//   team/roster.json          the roster (src/team.js); a player's email is only sent to coaches
//   kb/notes.json             the team helper's notes
//   game/scores.json          the game's leaderboard (src/game.js)
//   access/names.json         the name each person typed for themselves, for the leaderboard (src/names.js)
// Coaches (admins) can do everything. A player's "editors" can change that player's
// nickname, bio and photo. Admins set who the editors are. A guest is never an editor.

import { getSession, handleAuth, cognitoConfig } from "./auth.js";
import { roleOf, readMembers, updateMembers, setPeople, membersView, cleanEmail, adminList, syncPlayerEmails, typeOf, listGuests, addGuest, removeGuest, MAX_GUESTS } from "./members.js";
import { handleChat, handleKb } from "./chat.js";
import { readRoster, saveRoster, dropRosterEmails } from "./team.js";
import { handleGame, publicBoard } from "./game.js";
import { readNames, displayName, saveName, dropNames } from "./names.js";

const MAX_IMAGE = 10 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_EDITORS = 20;
const ID_RE = /^[a-z0-9-]{1,60}$/;

// Sent on every response.
const SECURITY_HEADERS = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
    "font-src https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; " +
    "base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Strict-Transport-Security": "max-age=31536000",
};

export default {
  async fetch(request, env) {
    let res, cookies = [];
    try {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/auth/")) res = await handleAuth(request, env, async (email) => (await roleOf(env, email)).member);
      else {
        const session = await getSession(request, env);
        cookies = session.cookies;
        res = await handle(request, env, url, session.user);
      }
    } catch (e) {
      console.error(e);
      res = new Response("Something went wrong", { status: 500 });
    }
    const out = new Response(res.body, res);
    for (const c of cookies) out.headers.append("set-cookie", c);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!out.headers.has(k)) out.headers.set(k, v);
    return out;
  },
};

async function handle(request, env, url, user) {
    const method = request.method;
    const path = url.pathname;

    // Public pages, script and logo. Nothing private lives in ./public.
    if (!path.startsWith("/api/") && !path.startsWith("/photos/")) {
      if (method !== "GET" && method !== "HEAD") return new Response("Method not allowed", { status: 405 });
      // The game (play.html and public/game/) is public. It holds nothing about the team: the roster
      // comes from /api/players, and only a signed-in member gets it. Everyone else plays with made-up names.
      const res = await env.ASSETS.fetch(request);
      const out = new Response(res.body, res);
      out.headers.set("cache-control", "no-cache");
      return out;
    }

    // Changes must come from this site's own pages (blocks cross-site requests).
    if (method !== "GET" && method !== "HEAD") {
      const origin = request.headers.get("origin");
      if (origin && origin !== url.origin) return forbidden();
      if (request.headers.get("sec-fetch-site") && request.headers.get("sec-fetch-site") !== "same-origin") return forbidden();
    }

    const email = user ? user.email : "";
    const role = await roleOf(env, email);
    const isAdmin = role.admin;
    const guest = role.type === "guest"; // may look and play the game; may not add or change anything else
    const noStore = { headers: { "cache-control": "no-store" } };

    // ---- Open to everyone ----
    if (path === "/api/me" && method === "GET") {
      // For someone on the team's list: the name they typed for the leaderboard, and what the board shows for them.
      let mine = {};
      if (role.member && env.PHOTOS) {
        const [names, roster] = await Promise.all([readNames(env), readRoster(env)]);
        // "fallback" is what the board shows when both are empty: her roster name, or the start of the address.
        mine = { first: (names[email] || {}).first || "", last: (names[email] || {}).last || "", name: displayName(email, names, roster), fallback: displayName(email, {}, roster) };
      }
      return Response.json({ loginReady: !!cognitoConfig(env), signedIn: !!email, email, member: role.member, admin: isAdmin, type: role.type, chat: !!env.AI, ...mine }, noStore);
    }
    if (path === "/api/chat" && method === "POST") return handleChat(request, env, { email, member: role.member && !guest });
    // The game's leaderboard for the home page, numbers only: no names for anyone who is not a signed-in member.
    if (path === "/api/board" && method === "GET") {
      if (!env.PHOTOS) return new Response("Storage isn't set up yet", { status: 503 });
      return publicBoard(env);
    }

    // ---- Everything below is for approved members ----
    if (!email) return new Response("Please sign in", { status: 401, ...noStore });
    if (!role.member) return new Response("This email isn't on the team's invite list", { status: 403, ...noStore });

    if (path === "/api/kb") {
      if (guest && method !== "GET") return forbidden();
      return handleKb(request, env, { email, admin: isAdmin });
    }

    // Your own name for the leaderboard: { first, last }, both optional. Everyone on the list may set
    // theirs, a guest too. Nobody can set anyone else's.
    if (path === "/api/me" && method === "PUT") {
      if (!env.PHOTOS) return new Response("Storage isn't set up yet", { status: 503 });
      const allowed = new Set([...Object.keys((await readMembers(env)).approved), ...(await adminList(env))]);
      const saved = await saveName(env, email, await request.json().catch(() => null), allowed);
      if (saved.error) return bad(saved.error);
      const roster = await readRoster(env);
      return Response.json({ first: saved.first, last: saved.last, name: displayName(email, saved.names, roster), fallback: displayName(email, {}, roster) }, noStore);
    }

    // The game's leaderboard. Everyone invited can read it and is on it, a guest too.
    if (path === "/api/game") {
      if (!env.PHOTOS) return new Response("Storage isn't set up yet", { status: 503 });
      return handleGame(request, env, { email });
    }

    // A parent's or a player's own guests (a coach can use it too). { email } to add or remove one.
    if (path === "/api/guests") {
      if (role.type !== "parent" && role.type !== "player" && !isAdmin) return forbidden();
      if (!env.PHOTOS) return new Response("Storage isn't set up yet", { status: 503 });
      if (method === "GET") return Response.json({ guests: await listGuests(env, email), max: MAX_GUESTS }, noStore);
      if (method !== "POST" && method !== "DELETE") return new Response("Method not allowed", { status: 405 });
      const body = await request.json().catch(() => null);
      const done = await (method === "POST" ? addGuest : removeGuest)(env, email, body && body.email);
      if (done.error) return bad(done.error);
      return Response.json({ guests: done.guests, max: MAX_GUESTS }, noStore);
    }

    if (path === "/api/members") {
      if (!isAdmin) return forbidden();
      if (!env.PHOTOS) return new Response("Storage isn't set up yet", { status: 503 });
      if (method === "GET") return Response.json(await membersView(await readMembers(env), env), noStore);
      if (method === "POST") {
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== "object") return bad("Expected JSON");
        const m = await updateMembers(env, email, body);
        await forgetUninvited(env, email, m);
        return Response.json(await membersView(m, env), noStore);
      }
      // Whole list at once: { people: [{ email, type, players: [ids] }], seen: [emails] }.
      // "players" are the player pages that person may edit (never a guest).
      if (method === "PUT") {
        const body = await request.json().catch(() => null);
        const people = body && body.people;
        const saved = await setPeople(env, email, people, body && body.seen);
        if (saved.error) return bad(saved.error);
        for (const p of await readRoster(env)) {
          const editors = people.filter((x) => Array.isArray(x.players) && x.players.includes(p.id)).map((x) => cleanEmail(x.email))
            .filter((e) => typeOf(saved.approved[e]) !== "guest").slice(0, MAX_EDITORS);
          const info = await readInfo(env, p.id);
          if ([...(info.editors || [])].sort().join() === [...editors].sort().join()) continue;
          await env.PHOTOS.put(`players/${p.id}.json`, JSON.stringify({ ...info, editors, updatedBy: email, updatedAt: new Date().toISOString() }), { httpMetadata: { contentType: "application/json" } });
        }
        await forgetUninvited(env, email, saved);
        return Response.json(await membersView(saved, env), noStore);
      }
      return new Response("Method not allowed", { status: 405 });
    }

    if (!env.PHOTOS) return new Response("Photo storage isn't set up yet", { status: 503 });

    try {
      // ---- Serve stored files ----
      if (path.startsWith("/photos/") && method === "GET") {
        const key = decodeURIComponent(path.slice("/photos/".length));
        if (!/^(album|players)\/[a-z0-9.-]+$/.test(key) || key.endsWith(".json")) return notFound();
        const obj = await env.PHOTOS.get(key);
        if (!obj) return notFound();
        const headers = new Headers();
        obj.writeHttpMetadata(headers);
        headers.set("etag", obj.httpEtag);
        headers.set("cache-control", "private, max-age=86400");
        // Stored files are only ever shown as images, never run as a page.
        headers.set("content-security-policy", "default-src 'none'; img-src 'self'; sandbox");
        headers.set("content-disposition", "inline");
        return new Response(obj.body, { headers });
      }

      // ---- Album ----
      if (path === "/api/photos" && method === "GET") {
        const out = [];
        let cursor;
        do {
          const list = await env.PHOTOS.list({ prefix: "album/", cursor, include: ["customMetadata"] });
          for (const o of list.objects) {
            out.push({ key: o.key, at: o.uploaded, mine: o.customMetadata?.by === email });
          }
          cursor = list.truncated ? list.cursor : undefined;
        } while (cursor);
        out.sort((a, b) => (a.at < b.at ? 1 : -1));
        return Response.json(out);
      }

      if (path === "/api/photos" && method === "POST") {
        if (guest) return forbidden();
        const img = await readImage(request);
        if (img.error) return bad(img.error);
        const key = `album/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${img.ext}`;
        await env.PHOTOS.put(key, img.body, {
          httpMetadata: { contentType: img.type },
          customMetadata: { by: email },
        });
        return Response.json({ key });
      }

      if (path.startsWith("/api/photos/album/") && method === "DELETE") {
        const key = path.slice("/api/photos/".length);
        if (!/^album\/[a-z0-9.-]+$/.test(key)) return notFound();
        const head = await env.PHOTOS.head(key);
        if (!head) return notFound();
        if (guest || (!isAdmin && head.customMetadata?.by !== email)) return forbidden();
        await env.PHOTOS.delete(key);
        return Response.json({ ok: true });
      }

      // ---- Players ----
      if (path === "/api/players" && method === "GET") {
        const out = {};
        let cursor;
        do {
          const list = await env.PHOTOS.list({ prefix: "players/", cursor });
          for (const o of list.objects) {
            const m = /^players\/([a-z0-9-]+)\.(json|jpg|png|webp)$/.exec(o.key);
            if (!m) continue;
            const p = (out[m[1]] ||= {});
            if (m[2] === "json") p.json = true;
            else p.photo = `/photos/${o.key}?v=${o.uploaded.getTime()}`;
          }
          cursor = list.truncated ? list.cursor : undefined;
        } while (cursor);
        await Promise.all(
          Object.entries(out).map(async ([id, p]) => {
            const info = p.json ? await readInfo(env, id) : {};
            delete p.json;
            p.nick = info.nick || "";
            p.bio = info.bio || "";
            if (info.n != null) p.n = info.n;
            p.canEdit = isAdmin || (!guest && (info.editors || []).includes(email));
            if (isAdmin) p.editors = info.editors || [];
          })
        );
        // A player's email address is for coaches only.
        // "you" marks the signed-in player's own entry (the game starts her as quarterback).
        const roster = (await readRoster(env)).map(({ email: playerEmail, ...p }) => ({ ...p, ...(isAdmin && playerEmail ? { email: playerEmail } : {}), ...(playerEmail && playerEmail === email ? { you: true } : {}) }));
        return Response.json({ admin: isAdmin, email, roster, players: out }, noStore);
      }

      // Coach: replace the roster. Removing a player also removes their bio and photo.
      if (path === "/api/roster" && method === "PUT") {
        if (!isAdmin) return forbidden();
        const body = await request.json().catch(() => null);
        const saved = await saveRoster(env, email, body && body.players);
        if (saved.error) return bad(saved.error);
        for (const id of saved.removed) {
          await deletePlayerPhotos(env, id);
          await env.PHOTOS.delete(`players/${id}.json`);
        }
        // Player emails. A new address goes on the invite list and may edit that player's own page.
        // An address taken off the roster loses what the roster gave it.
        const was = new Map(saved.before.map((p) => [p.id, p.email || ""]));
        const inUse = new Set(saved.players.map((p) => p.email).filter(Boolean));
        const add = [];
        for (const p of saved.players) {
          if (!p.email || p.email === was.get(p.id)) continue;
          add.push(p.email);
          const info = await readInfo(env, p.id);
          if ((info.editors || []).includes(p.email)) continue;
          const editors = [...(info.editors || []), p.email].slice(-MAX_EDITORS);
          await env.PHOTOS.put(`players/${p.id}.json`, JSON.stringify({ ...info, editors, updatedBy: email, updatedAt: new Date().toISOString() }), { httpMetadata: { contentType: "application/json" } });
        }
        const drop = [...new Set(was.values())].filter((e) => e && !inUse.has(e));
        const synced = await syncPlayerEmails(env, email, add, drop);
        if (synced.error) {
          await forgetUninvited(env, email, await readMembers(env));
          return bad(`The roster is saved, but not every player email could be kept. ${synced.error}`);
        }
        if (synced.removed.length) await unlinkEditors(env, email, synced.removed);
        return Response.json({ roster: saved.players, invited: synced.invited, uninvited: synced.removed }, noStore);
      }

      const pm = /^\/api\/players\/([a-z0-9-]+)(\/photo)?$/.exec(path);
      if (pm && ID_RE.test(pm[1])) {
        const id = pm[1];
        const info = await readInfo(env, id);
        const canEdit = isAdmin || (!guest && (info.editors || []).includes(email));

        if (!pm[2] && method === "PUT") {
          if (!canEdit) return forbidden();
          const body = await request.json().catch(() => null);
          if (!body || typeof body !== "object") return bad("Expected JSON");
          if (typeof body.bio === "string") info.bio = body.bio.slice(0, 1200).trim();
          if (typeof body.nick === "string") info.nick = body.nick.slice(0, 40).trim();
          if (isAdmin) {
            if (body.n === null || body.n === "") delete info.n;
            else if (body.n !== undefined && Number.isInteger(Number(body.n)) && Number(body.n) >= 0 && Number(body.n) < 100) info.n = Number(body.n);
            if (Array.isArray(body.editors)) {
              info.editors = [...new Set(body.editors.map(cleanEmail).filter(Boolean))].slice(0, MAX_EDITORS);
            }
          }
          info.updatedBy = email;
          info.updatedAt = new Date().toISOString();
          await env.PHOTOS.put(`players/${id}.json`, JSON.stringify(info), { httpMetadata: { contentType: "application/json" } });
          return Response.json({ ok: true });
        }

        if (pm[2] && method === "PUT") {
          if (!canEdit) return forbidden();
          const img = await readImage(request);
          if (img.error) return bad(img.error);
          await deletePlayerPhotos(env, id);
          await env.PHOTOS.put(`players/${id}.${img.ext}`, img.body, {
            httpMetadata: { contentType: img.type },
            customMetadata: { by: email },
          });
          return Response.json({ ok: true });
        }

        if (pm[2] && method === "DELETE") {
          if (!canEdit) return forbidden();
          await deletePlayerPhotos(env, id);
          return Response.json({ ok: true });
        }
      }

      return notFound();
    } catch (e) {
      console.error(e);
      return new Response("Something went wrong", { status: 500 });
    }
}

async function readInfo(env, id) {
  const obj = await env.PHOTOS.get(`players/${id}.json`);
  if (!obj) return {};
  try {
    return await obj.json();
  } catch {
    return {};
  }
}

// Take these addresses off every player page's editor list.
async function unlinkEditors(env, by, emails) {
  for (const p of await readRoster(env)) {
    const info = await readInfo(env, p.id);
    const editors = (info.editors || []).filter((e) => !emails.includes(e));
    if (editors.length === (info.editors || []).length) continue;
    await env.PHOTOS.put(`players/${p.id}.json`, JSON.stringify({ ...info, editors, updatedBy: by, updatedAt: new Date().toISOString() }), { httpMetadata: { contentType: "application/json" } });
  }
}

// After an invite list change: a player's email that is no longer invited comes off the roster too,
// so a later roster save can't quietly let that address back in.
// The same goes for the leaderboard name that person typed.
async function forgetUninvited(env, by, m) {
  const allowed = new Set([...Object.keys(m.approved), ...(await adminList(env))]);
  await dropRosterEmails(env, by, allowed);
  await dropNames(env, allowed);
}

async function deletePlayerPhotos(env, id) {
  await env.PHOTOS.delete(["jpg", "png", "webp"].map((ext) => `players/${id}.${ext}`));
}

async function readImage(request) {
  const type = (request.headers.get("content-type") || "").split(";")[0].trim();
  if (!IMAGE_TYPES.includes(type)) return { error: "Please upload a JPEG, PNG or WebP image" };
  const len = Number(request.headers.get("content-length") || 0);
  if (len > MAX_IMAGE) return { error: "That image is too large (10 MB max)" };
  const body = await request.arrayBuffer();
  if (!body.byteLength || body.byteLength > MAX_IMAGE) return { error: "That image is empty or too large" };
  if (!looksLike(new Uint8Array(body, 0, Math.min(12, body.byteLength)), type)) return { error: "That file isn't a real image" };
  return { body, type, ext: type === "image/jpeg" ? "jpg" : type.split("/")[1] };
}

// Check the file's first bytes, so only real images are stored.
function looksLike(b, type) {
  const at = (sig, off = 0) => sig.every((x, i) => b[off + i] === x);
  if (type === "image/jpeg") return at([0xff, 0xd8, 0xff]);
  if (type === "image/png") return at([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (type === "image/webp") return at([0x52, 0x49, 0x46, 0x46]) && at([0x57, 0x45, 0x42, 0x50], 8);
  return false;
}

const notFound = () => new Response("Not found", { status: 404 });
const forbidden = () => new Response("You can't change this", { status: 403 });
const bad = (msg) => new Response(msg, { status: 400 });
