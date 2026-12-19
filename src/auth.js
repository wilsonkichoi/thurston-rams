// Sign-in with Amazon Cognito, password-free: email address, then a code sent by email.
//
// The page shows its own small sign-in box. The Worker talks to Cognito's public API:
//   POST /auth/start   { email }  -> Cognito emails a code (only for addresses on the invite list)
//   POST /auth/verify  { code }   -> Cognito checks the code and returns tokens
//   POST /auth/logout
// The person only ever types their email and a 6-digit code:
//   first time for an address: Cognito "sign up" (with a random throwaway password nobody ever
//     sees, because Cognito insists on one) and its 6-digit confirmation code;
//   after that: Cognito's 6-digit account-recovery code, which swaps in a new throwaway
//     password and signs in with it. (Cognito's EMAIL_OTP sign-in code is fixed at 8 digits;
//     it is kept only as a fallback.)
//
// Tokens are kept in HttpOnly cookies the page's JavaScript can't read:
//   __Host-rams_id   the ID token (signed by Cognito; checked on every request)
//   __Host-rams_rt   the refresh token (used to get a fresh ID token when it expires)
// No secret is stored anywhere: the app client is "public" and tokens are verified against
// Cognito's published keys. Settings (wrangler.jsonc vars): COGNITO_POOL_ID, COGNITO_CLIENT_ID.

const ID_COOKIE = "__Host-rams_id";
const RT_COOKIE = "__Host-rams_rt";
const FLOW_COOKIE = "__Host-rams_flow";
const SESSION_DAYS = 180;
// Accounts kept shut until the site has replaced their password (see "Holds" below).
const HOLD_PREFIX = "access/holds/";
const CLOSED = Infinity;

const enc = new TextEncoder();
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const toB64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const jsonPart = (s) => JSON.parse(new TextDecoder().decode(fromB64url(s)));
const rand = (n = 32) => toB64url(crypto.getRandomValues(new Uint8Array(n)));

export function cognitoConfig(env) {
  const pool = (env.COGNITO_POOL_ID || "").trim();
  const client = (env.COGNITO_CLIENT_ID || "").trim();
  const m = /^([a-z]{2}(?:-[a-z]+)+-\d+)_[0-9A-Za-z]+$/.exec(pool);
  if (!m || !/^[0-9A-Za-z]+$/.test(client)) return null;
  const api = `https://cognito-idp.${m[1]}.amazonaws.com`;
  return { pool, client, api, issuer: `${api}/${pool}` };
}

// One call to Cognito's public API. Returns { ok, data } or { ok: false, error: "SomeException" }.
async function cognito(cfg, action, body) {
  const res = await fetch(`${cfg.api}/`, {
    method: "POST",
    headers: { "content-type": "application/x-amz-json-1.1", "x-amz-target": `AWSCognitoIdentityProviderService.${action}` },
    body: JSON.stringify({ ClientId: cfg.client, ...body }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok) return { ok: true, data };
  return { ok: false, error: String(data.__type || "Error").split("#").pop(), message: data.message || "" };
}

// ---- Cookies ----

function readCookies(request) {
  const out = {};
  for (const part of (request.headers.get("cookie") || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}
const setCookie = (name, value, maxAge) => `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
const clearCookie = (name) => setCookie(name, "", 0);

// ---- Token check (RS256, keys from the user pool's published key set) ----

let keyCache = { at: 0, issuer: "", keys: [] };

async function getKeys(cfg, refresh = false) {
  const age = Date.now() - keyCache.at;
  const fresh = keyCache.issuer === cfg.issuer && keyCache.keys.length && age < 60 * 60 * 1000;
  // Refresh early (at most once a minute) when a token names a key we don't have.
  if (fresh && !(refresh && age > 60 * 1000)) return keyCache.keys;
  const res = await fetch(`${cfg.issuer}/.well-known/jwks.json`);
  if (!res.ok) throw new Error("key fetch failed");
  const { keys } = await res.json();
  keyCache = { at: Date.now(), issuer: cfg.issuer, keys };
  return keys;
}

export async function verifyIdToken(token, cfg, { nonce, allowExpired = false } = {}) {
  const parts = (token || "").split(".");
  if (parts.length !== 3) return null;
  try {
    const header = jsonPart(parts[0]);
    const p = jsonPart(parts[1]);
    if (header.alg !== "RS256") return null;
    let jwk = (await getKeys(cfg)).find((k) => k.kid === header.kid);
    if (!jwk) jwk = (await getKeys(cfg, true)).find((k) => k.kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, fromB64url(parts[2]), enc.encode(`${parts[0]}.${parts[1]}`));
    if (!ok) return null;

    const now = Math.floor(Date.now() / 1000);
    if (p.iss !== cfg.issuer) return null;
    if (p.aud !== cfg.client) return null;
    if (p.token_use !== "id") return null;
    if (typeof p.exp !== "number") return null;
    if (p.exp < now) return allowExpired ? { expired: true } : null;
    if (nonce !== undefined && p.nonce !== nonce) return null;
    if (typeof p.email !== "string" || !p.email.includes("@")) return null;
    // Only addresses the person proved they own (Cognito emails a code at sign-up).
    if (p.email_verified !== true && p.email_verified !== "true") return null;
    // authTime: when this session began (the moment the person signed in), in seconds.
    return { email: p.email.toLowerCase(), authTime: typeof p.auth_time === "number" ? p.auth_time : 0 };
  } catch {
    return null;
  }
}

// ---- Holds ----
// Cognito's sign-up is open to anyone who knows the app client id, and that id is public.
// So a stranger can start a sign-up for an invited address before its owner ever visits,
// choosing the account's password. The owner would later confirm that account with the
// emailed code, and the stranger's password would then sign in as them.
// The site therefore never trusts an account it finds half signed-up. It puts a hold on the
// address (R2: access/holds/<email>), and while the hold says "closed" no session for that
// address is accepted. The hold opens only after the person has typed a recovery code, which
// swaps in a new throwaway password. From then on the hold holds a time, and only sessions
// that began at or after it are accepted, which shuts out anything started with the old password.
const holdKey = (email) => HOLD_PREFIX + encodeURIComponent(email);
async function getHold(env, email) {
  if (!env.PHOTOS) return null;
  const obj = await env.PHOTOS.get(holdKey(email));
  if (!obj) return null;
  const n = Number(await obj.text());
  return Number.isFinite(n) && n > 0 ? n : CLOSED; // anything unreadable counts as closed
}
async function putHold(env, email, value) {
  await env.PHOTOS.put(holdKey(email), value === CLOSED ? "closed" : String(value), { httpMetadata: { contentType: "text/plain" } });
}
async function sessionAllowed(env, v) {
  const hold = await getHold(env, v.email);
  return hold === null || v.authTime >= hold;
}
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

// ---- Who is asking? ----
// Returns { user: { email } | null, cookies: [Set-Cookie values to add to the response] }.
export async function getSession(request, env) {
  const cfg = cognitoConfig(env);
  const out = { user: null, cookies: [] };
  if (!cfg) return out; // Fail closed: without Cognito configured, nobody is signed in.
  const c = readCookies(request);
  if (!c[ID_COOKIE] && !c[RT_COOKIE]) return out;

  if (c[ID_COOKIE]) {
    const v = await verifyIdToken(c[ID_COOKIE], cfg, { allowExpired: true });
    if (v && !v.expired) {
      if (await sessionAllowed(env, v)) out.user = v;
      return out;
    }
  }
  // ID token missing or expired: get a new one with the refresh token.
  if (c[RT_COOKIE]) {
    const r = await cognito(cfg, "InitiateAuth", { AuthFlow: "REFRESH_TOKEN_AUTH", AuthParameters: { REFRESH_TOKEN: c[RT_COOKIE] } });
    const idToken = r.ok && r.data.AuthenticationResult?.IdToken;
    const v = idToken ? await verifyIdToken(idToken, cfg) : null;
    if (v && (await sessionAllowed(env, v))) {
      out.user = v;
      out.cookies.push(setCookie(ID_COOKIE, idToken, SESSION_DAYS * 86400));
      return out;
    }
    // Cognito unreachable is not the same as "signed out": keep the cookies and try again next time.
    if (!r.ok && !["NotAuthorizedException", "UserNotFoundException", "InvalidParameterException"].includes(r.error)) return out;
  }
  out.cookies.push(clearCookie(ID_COOKIE), clearCookie(RT_COOKIE));
  return out;
}

// ---- /auth/start, /auth/verify, /auth/logout ----

const reply = (body, status = 200, cookies = []) => {
  const headers = new Headers({ "content-type": "application/json", "cache-control": "no-store" });
  for (const c of cookies) headers.append("set-cookie", c);
  return new Response(JSON.stringify(body), { status, headers });
};
const SENT = "If that address is on the team's list, a code is on its way. It can take a minute.";
const CODE_RE = /^\d{4,8}$/;
// The flow cookie remembers, between the two steps, who is signing in and Cognito's session.
const packFlow = (f) => toB64url(enc.encode(JSON.stringify(f)));
const readFlow = (request) => {
  try {
    const f = jsonPart(readCookies(request)[FLOW_COOKIE] || "");
    return f && typeof f.email === "string" ? f : null;
  } catch {
    return null;
  }
};
const throwaway = () => rand(32) + "aA1!";
// Cognito stamps sessions to the second. Waiting this long puts a new session in a later second.
const HOLD_GAP_MS = 1100;

// isInvited(email) -> bool: only invited addresses (and coaches) can ask for a code.
export async function handleAuth(request, env, isInvited) {
  const url = new URL(request.url);
  const cfg = cognitoConfig(env);
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  // Only this site's own pages may call these.
  const origin = request.headers.get("origin");
  if ((origin && origin !== url.origin) || (request.headers.get("sec-fetch-site") || "same-origin") !== "same-origin") return reply({ error: "Not allowed" }, 403);

  if (url.pathname === "/auth/logout") {
    const rt = readCookies(request)[RT_COOKIE];
    // Best effort: make the refresh token useless everywhere.
    if (cfg && rt) await cognito(cfg, "RevokeToken", { Token: rt }).catch(() => {});
    return reply({ ok: true }, 200, [clearCookie(ID_COOKIE), clearCookie(RT_COOKIE), clearCookie(FLOW_COOKIE)]);
  }

  if (!cfg) return reply({ error: "Sign-in isn't set up yet. Please check back soon." }, 503);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return reply({ error: "Something went wrong. Please try again." }, 400);

  if (url.pathname === "/auth/start") {
    const email = String(body.email || "").trim().toLowerCase();
    if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return reply({ error: "That doesn't look like an email address." }, 400);
    if (env.AUTH_LIMIT) {
      const { success } = await env.AUTH_LIMIT.limit({ key: request.headers.get("cf-connecting-ip") || "anon" });
      if (!success) return reply({ error: "Too many tries. Wait a minute, then try again." }, 429);
    }
    // Same answer whether or not the address is invited, so the list can't be probed.
    if (!(await isInvited(email))) return reply({ ok: true, message: SENT }, 200, [setCookie(FLOW_COOKIE, packFlow({ email, mode: "none" }), 900)]);

    // New here? Create the Cognito user; Cognito emails a confirmation code.
    const up = await cognito(cfg, "SignUp", { Username: email, Password: throwaway(), UserAttributes: [{ Name: "email", Value: email }] });
    let flow;
    if (up.ok) flow = { email, mode: "signup", session: up.data.Session || "" };
    else if (up.error === "UsernameExistsException") {
      // Been here before. Ask without sending anything, to see what state the account is in.
      const probe = await cognito(cfg, "InitiateAuth", { AuthFlow: "USER_AUTH", AuthParameters: { USERNAME: email } });
      if (!probe.ok && probe.error === "UserNotConfirmedException") {
        // A sign-up for this address was started earlier and never finished. That may have been
        // this person, or a stranger calling Cognito directly, in which case the stranger chose
        // the account's password. Keep the address shut until that password has been replaced.
        if (!env.PHOTOS) return startFailed({ error: "NoStorageForHold", message: "" });
        await putHold(env, email, CLOSED);
        const again = await cognito(cfg, "ResendConfirmationCode", { Username: email });
        if (!again.ok) return startFailed(again);
        flow = { email, mode: "signup", session: "" };
      } else {
        // A 6-digit code, like the first time. Cognito's own sign-in code (EMAIL_OTP) is always
        // 8 digits, so we use its account-recovery code instead: typing it proves the person
        // owns the address, the throwaway password is replaced with a new one, and that signs in.
        const fp = await cognito(cfg, "ForgotPassword", { Username: email });
        if (fp.ok) flow = { email, mode: "reset" };
        else {
          // Recovery codes unavailable (for example too many in an hour): fall back to the 8-digit code.
          console.error("recovery code failed", fp.error, fp.message);
          // Not for an address on hold: only a recovery code replaces the password.
          if ((await getHold(env, email)) === CLOSED) return startFailed(fp);
          const r = await cognito(cfg, "InitiateAuth", { AuthFlow: "USER_AUTH", AuthParameters: { USERNAME: email, PREFERRED_CHALLENGE: "EMAIL_OTP" } });
          if (r.ok && r.data.ChallengeName === "EMAIL_OTP" && r.data.Session) flow = { email, mode: "otp", session: r.data.Session };
          else return startFailed(r);
        }
      }
    } else return startFailed(up);
    return reply({ ok: true, message: SENT }, 200, [setCookie(FLOW_COOKIE, packFlow(flow), 900)]);
  }

  if (url.pathname === "/auth/verify") {
    const flow = readFlow(request);
    const code = String(body.code || "").replace(/\s+/g, "");
    if (!flow) return reply({ error: "That code has expired. Please start again.", restart: true }, 400);
    if (!CODE_RE.test(code)) return reply({ error: "Type the numbers from the email." }, 400);
    const wrong = () => reply({ error: "That code didn't work. Check the newest email and try again." }, 400);
    if (flow.mode === "none") return wrong();

    let auth = null, resetPassword = "";
    if (flow.mode === "signup") {
      const c = await cognito(cfg, "ConfirmSignUp", { Username: flow.email, ConfirmationCode: code, ...(flow.session ? { Session: flow.session } : {}) });
      if (!c.ok) return ["CodeMismatchException", "ExpiredCodeException"].includes(c.error) ? wrong() : verifyFailed(c);
      // The address is proven. Sign in straight away with the session Cognito hands back.
      if (c.data.Session) {
        const r = await cognito(cfg, "InitiateAuth", { AuthFlow: "USER_AUTH", AuthParameters: { USERNAME: flow.email }, Session: c.data.Session });
        if (r.ok) auth = r.data.AuthenticationResult;
      }
      // Otherwise one more email, one more step: a recovery code, which also replaces whatever
      // password the account was created with.
      if (!auth) return oneMoreCode(cfg, env, flow.email, "Email confirmed. We sent one more code to finish signing in.");
    } else if (flow.mode === "reset") {
      const password = throwaway();
      const c = await cognito(cfg, "ConfirmForgotPassword", { Username: flow.email, ConfirmationCode: code, Password: password });
      if (!c.ok) return ["CodeMismatchException", "ExpiredCodeException"].includes(c.error) ? wrong() : verifyFailed(c);
      const r = await cognito(cfg, "InitiateAuth", { AuthFlow: "USER_AUTH", AuthParameters: { USERNAME: flow.email, PREFERRED_CHALLENGE: "PASSWORD", PASSWORD: password } });
      if (r.ok && r.data.AuthenticationResult) { auth = r.data.AuthenticationResult; resetPassword = password; }
      else {
        // Shouldn't happen. Rather than lock the person out, finish with Cognito's own sign-in code.
        console.error("sign-in after recovery code failed", r.error, r.message);
        const o = await cognito(cfg, "InitiateAuth", { AuthFlow: "USER_AUTH", AuthParameters: { USERNAME: flow.email, PREFERRED_CHALLENGE: "EMAIL_OTP" } });
        if (!(o.ok && o.data.ChallengeName === "EMAIL_OTP" && o.data.Session)) return verifyFailed(o);
        return reply({ ok: true, again: true, message: "Almost there. We sent one more code to finish signing in." }, 200, [setCookie(FLOW_COOKIE, packFlow({ email: flow.email, mode: "otp", session: o.data.Session }), 900)]);
      }
    } else {
      const r = await cognito(cfg, "RespondToAuthChallenge", { ChallengeName: "EMAIL_OTP", Session: flow.session, ChallengeResponses: { USERNAME: flow.email, EMAIL_OTP_CODE: code } });
      if (!r.ok) return ["CodeMismatchException", "ExpiredCodeException"].includes(r.error) ? wrong() : r.error === "NotAuthorizedException" ? reply({ error: "That code has expired. Please start again.", restart: true }, 400) : verifyFailed(r);
      if (!r.data.AuthenticationResult) {
        // Wrong code: Cognito asks again with a new session.
        if (r.data.Session) return reply({ error: "That code didn't work. Check the newest email and try again." }, 400, [setCookie(FLOW_COOKIE, packFlow({ ...flow, session: r.data.Session }), 900)]);
        return verifyFailed(r);
      }
      auth = r.data.AuthenticationResult;
    }

    let user = auth.IdToken ? await verifyIdToken(auth.IdToken, cfg) : null;
    if (!user || user.email !== flow.email) return reply({ error: "We couldn't confirm your sign-in. Please start again.", restart: true }, 400);

    if ((await getHold(env, flow.email)) === CLOSED) {
      // On hold (see "Holds"). Only a recovery code, which replaces the password, opens it.
      if (flow.mode !== "reset" || !resetPassword) return oneMoreCode(cfg, env, flow.email, "Almost there. We sent one more code to finish signing in.");
      // The old password is gone. End every session that began with it, then sign in afresh a
      // moment later, so that the new session's start time is later than any of theirs.
      if (auth.AccessToken) await cognito(cfg, "GlobalSignOut", { AccessToken: auth.AccessToken }).catch(() => {});
      await pause(HOLD_GAP_MS);
      const r = await cognito(cfg, "InitiateAuth", { AuthFlow: "USER_AUTH", AuthParameters: { USERNAME: flow.email, PREFERRED_CHALLENGE: "PASSWORD", PASSWORD: resetPassword } });
      const again = r.ok && r.data.AuthenticationResult;
      user = again && again.IdToken ? await verifyIdToken(again.IdToken, cfg) : null;
      if (!user || user.email !== flow.email || !user.authTime) return verifyFailed(r);
      auth = again;
      await putHold(env, flow.email, user.authTime);
    }
    const cookies = [clearCookie(FLOW_COOKIE), setCookie(ID_COOKIE, auth.IdToken, SESSION_DAYS * 86400)];
    if (auth.RefreshToken) cookies.push(setCookie(RT_COOKIE, auth.RefreshToken, SESSION_DAYS * 86400));
    return reply({ ok: true, signedIn: true }, 200, cookies);
  }

  return new Response("Not found", { status: 404 });
}

// Email a recovery code and move the sign-in on to that step. If recovery codes can't be sent
// right now, fall back to Cognito's own sign-in code, unless the address is on hold.
async function oneMoreCode(cfg, env, email, message) {
  const fp = await cognito(cfg, "ForgotPassword", { Username: email });
  if (fp.ok) return reply({ ok: true, again: true, message }, 200, [setCookie(FLOW_COOKIE, packFlow({ email, mode: "reset" }), 900)]);
  console.error("recovery code failed", fp.error, fp.message);
  if ((await getHold(env, email)) === CLOSED) return verifyFailed(fp);
  const r = await cognito(cfg, "InitiateAuth", { AuthFlow: "USER_AUTH", AuthParameters: { USERNAME: email, PREFERRED_CHALLENGE: "EMAIL_OTP" } });
  if (!(r.ok && r.data.ChallengeName === "EMAIL_OTP" && r.data.Session)) return verifyFailed(r);
  return reply({ ok: true, again: true, message }, 200, [setCookie(FLOW_COOKIE, packFlow({ email, mode: "otp", session: r.data.Session }), 900)]);
}

function startFailed(r) {
  console.error("sign-in start failed", r.error, r.message);
  if (r.error === "LimitExceededException" || r.error === "TooManyRequestsException" || r.error === "CodeDeliveryFailureException")
    return reply({ error: "We can't send more codes right now. Please try again in a little while." }, 429);
  return reply({ error: "Sign-in isn't working right now. Please tell Coach." }, 502);
}
function verifyFailed(r) {
  console.error("sign-in verify failed", r.error, r.message);
  if (r.error === "LimitExceededException" || r.error === "TooManyRequestsException") return reply({ error: "Too many tries. Wait a few minutes, then start again.", restart: true }, 429);
  return reply({ error: "Sign-in isn't working right now. Please tell Coach.", restart: true }, 502);
}
