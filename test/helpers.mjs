// Test doubles: in-memory R2, static assets from ./public, a fake Cognito and a fake AI model.
import { readFile } from "node:fs/promises";
import { webcrypto as crypto, createHmac } from "node:crypto";

export const SITE = "https://rams.test";
export const CFG = { COGNITO_POOL_ID: "us-west-2_TestPool1", COGNITO_CLIENT_ID: "client123abc" };
// The app client only the Worker can use (see DEPLOY.md, "Lock sign-up to the site").
export const LOCKED = { COGNITO_SERVER_CLIENT_ID: "server456def", COGNITO_SERVER_CLIENT_SECRET: "made-up-client-secret" };
const API = "https://cognito-idp.us-west-2.amazonaws.com";
const ISSUER = `${API}/${CFG.COGNITO_POOL_ID}`;

export function memoryBucket() {
  const store = new Map();
  let version = 0;
  const wrap = (key, v) => ({ key, uploaded: v.uploaded, customMetadata: v.customMetadata, etag: v.etag, httpEtag: `"${v.etag}"`, body: v.body,
    json: async () => JSON.parse(typeof v.body === "string" ? v.body : new TextDecoder().decode(v.body)),
    text: async () => (typeof v.body === "string" ? v.body : new TextDecoder().decode(v.body)),
    writeHttpMetadata: (h) => v.httpMetadata?.contentType && h.set("content-type", v.httpMetadata.contentType) });
  return {
    store,
    dump(key) { const v = store.get(key); return v && (typeof v.body === "string" ? v.body : new TextDecoder().decode(v.body)); },
    async get(key) { const v = store.get(key); return v ? wrap(key, v) : null; },
    async head(key) { const v = store.get(key); return v ? wrap(key, v) : null; },
    // Like R2: with onlyIf.etagMatches, nothing is written and null comes back if the file has changed since.
    async put(key, body, { onlyIf, ...opt } = {}) {
      if (onlyIf && store.get(key)?.etag !== onlyIf.etagMatches) return null;
      store.set(key, { body, uploaded: new Date(), ...opt, etag: "v" + ++version });
      return wrap(key, store.get(key));
    },
    async delete(keys) { for (const k of [].concat(keys)) store.delete(k); },
    async list({ prefix }) { return { truncated: false, objects: [...store].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => wrap(k, v)) }; },
  };
}

const TYPES = { html: "text/html", js: "text/javascript", webp: "image/webp" };
export const assets = { async fetch(request) {
  let p = new URL(request.url).pathname; if (p === "/") p = "/index.html";
  if (!/\.[a-z0-9]+$/.test(p)) p += ".html"; // like Cloudflare: /play serves play.html
  try { return new Response(await readFile(new URL("../public" + p, import.meta.url)), { headers: { "content-type": TYPES[p.split(".").pop()] || "application/octet-stream" } }); }
  catch { return new Response("Not found", { status: 404 }); }
} };

const b64 = (x) => Buffer.from(x).toString("base64url");

// A pretend Cognito: signs ID tokens with its own key and answers the key-set and token endpoints.
export async function fakeCognito() {
  const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const jwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  const sign = async (claims, key = pair.privateKey) => {
    const now = Math.floor(Date.now() / 1000);
    const body = `${b64(JSON.stringify({ alg: "RS256", kid: "k1" }))}.${b64(JSON.stringify({ iss: ISSUER, aud: CFG.COGNITO_CLIENT_ID, token_use: "id", exp: now + 3600, iat: now, auth_time: now, email_verified: true, ...claims }))}`;
    return `${body}.${b64(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(body)))}`;
  };
  // users: email -> { confirmed, code (sign-up code), password }. otps: session -> { email, code }.
  const state = { users: new Map(), otps: new Map(), refresh: new Map(), sent: [], calls: [], sign, pair, sessionOnConfirm: true, down: false, openClient: true };
  const err = (type, status = 400) => new Response(JSON.stringify({ __type: type, message: type }), { status });
  const digits = (n) => String(Math.floor(Math.random() * 10 ** n)).padStart(n, "0");
  // A refreshed ID token keeps the time the session began (auth_time), as Cognito's does.
  const began = new Map();
  let aud = CFG.COGNITO_CLIENT_ID; // the app client of the call being answered
  const tokens = async (email) => { const rt = "rt-" + crypto.randomUUID(), at = Math.floor(Date.now() / 1000); state.refresh.set(rt, email); began.set(rt, at); return { AuthenticationResult: { IdToken: await sign({ email, aud, auth_time: at }), AccessToken: "at:" + email, RefreshToken: rt } }; };
  const actions = {
    async SignUp(b) {
      if (state.users.has(b.Username)) return err("UsernameExistsException");
      if (!b.Password || b.Password.length < 8) return err("InvalidPasswordException");
      const code = digits(6);
      state.users.set(b.Username, { confirmed: false, code, password: b.Password });
      state.sent.push({ to: b.Username, code, kind: "signup" });
      return Response.json({ UserConfirmed: false, Session: "signup-session" });
    },
    async ResendConfirmationCode(b) {
      const u = state.users.get(b.Username); if (!u) return err("UserNotFoundException");
      u.code = digits(6); state.sent.push({ to: b.Username, code: u.code, kind: "signup" });
      return Response.json({});
    },
    async ConfirmSignUp(b) {
      const u = state.users.get(b.Username);
      if (!u || u.code !== b.ConfirmationCode) return err("CodeMismatchException");
      u.confirmed = true;
      // Like Cognito, hand back a session only to whoever passed the one from SignUp.
      return Response.json(state.sessionOnConfirm && b.Session ? { Session: "confirmed:" + b.Username } : {});
    },
    async InitiateAuth(b) {
      if (b.AuthFlow === "REFRESH_TOKEN_AUTH") {
        const email = state.refresh.get(b.AuthParameters.REFRESH_TOKEN);
        return email ? Response.json({ AuthenticationResult: { IdToken: await sign({ email, auth_time: began.get(b.AuthParameters.REFRESH_TOKEN) }), AccessToken: "at:" + email } }) : err("NotAuthorizedException");
      }
      const email = b.AuthParameters.USERNAME, u = state.users.get(email);
      // As the real service answers (checked 2026-12-19): with no challenge named it offers the
      // choices whatever the account's state; a half signed-up account is only refused as
      // "not confirmed" once the right password is given.
      if (!b.AuthParameters.PREFERRED_CHALLENGE && !b.Session) return Response.json({ ChallengeName: "SELECT_CHALLENGE", AvailableChallenges: ["PASSWORD_SRP", "PASSWORD", "EMAIL_OTP"], Session: "select" });
      if (!u) return err("NotAuthorizedException");
      if (b.AuthParameters.PREFERRED_CHALLENGE === "PASSWORD") {
        if (state.noPassword || b.AuthParameters.PASSWORD !== u.password) return err("NotAuthorizedException");
        return u.confirmed ? Response.json(await tokens(email)) : err("UserNotConfirmedException");
      }
      if (!u.confirmed) return err("UserNotConfirmedException");
      if (b.Session) return b.Session === "confirmed:" + email ? Response.json(await tokens(email)) : err("NotAuthorizedException");
      const session = "otp-" + crypto.randomUUID(), code = digits(8);
      state.otps.set(session, { email, code }); state.sent.push({ to: email, code, kind: "otp" });
      return Response.json({ ChallengeName: "EMAIL_OTP", Session: session });
    },
    async GetTokensFromRefreshToken(b) {
      const email = state.refresh.get(b.RefreshToken);
      return email ? Response.json({ AuthenticationResult: { IdToken: await sign({ email, aud, auth_time: began.get(b.RefreshToken) }), AccessToken: "at:" + email } }) : err("NotAuthorizedException");
    },
    async RespondToAuthChallenge(b) {
      const o = state.otps.get(b.Session);
      if (!o || o.email !== b.ChallengeResponses.USERNAME) return err("NotAuthorizedException");
      state.otps.delete(b.Session);
      if (o.code !== b.ChallengeResponses.EMAIL_OTP_CODE) return err("CodeMismatchException");
      return Response.json(await tokens(o.email));
    },
    async ForgotPassword(b) {
      const u = state.users.get(b.Username);
      if (state.noRecovery) return err("LimitExceededException");
      if (!u) return Response.json({ CodeDeliveryDetails: {} }); // pretends, sends nothing
      // The real service's answer for a half signed-up account (checked 2026-12-19).
      if (!u.confirmed) return err("InvalidParameterException");
      u.reset = digits(6); state.sent.push({ to: b.Username, code: u.reset, kind: "reset" });
      return Response.json({ CodeDeliveryDetails: {} });
    },
    async ConfirmForgotPassword(b) {
      const u = state.users.get(b.Username);
      if (!u || !u.reset || u.reset !== b.ConfirmationCode) return err("CodeMismatchException");
      if (!b.Password || b.Password.length < 8) return err("InvalidPasswordException");
      u.reset = null; u.password = b.Password;
      return Response.json({});
    },
    async RevokeToken(b) { state.refresh.delete(b.Token); return Response.json({}); },
    async GlobalSignOut(b) {
      const email = String(b.AccessToken || "").slice(3);
      for (const [rt, e] of state.refresh) if (e === email) state.refresh.delete(rt);
      return Response.json({});
    },
  };
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input.url || input);
    if (url === `${ISSUER}/.well-known/jwks.json`) return Response.json({ keys: [jwk] });
    if (url === `${API}/`) {
      const action = new Headers(init.headers).get("x-amz-target").split(".")[1];
      const body = JSON.parse(init.body);
      state.calls.push(action);
      if (state.down) return new Response("{}", { status: 500 });
      if (body.ClientId === LOCKED.COGNITO_SERVER_CLIENT_ID) {
        // An app client with a secret: every call has to prove it knows the secret.
        const at = body.AuthParameters || body.ChallengeResponses, user = at ? at.USERNAME : body.Username;
        const hash = createHmac("sha256", LOCKED.COGNITO_SERVER_CLIENT_SECRET).update(user + body.ClientId).digest("base64");
        const plain = ["RevokeToken", "GetTokensFromRefreshToken"].includes(action);
        if (action !== "GlobalSignOut" && (plain ? body.ClientSecret !== LOCKED.COGNITO_SERVER_CLIENT_SECRET : (at ? at.SECRET_HASH : body.SecretHash) !== hash)) return err("NotAuthorizedException");
      } else if (body.ClientId !== CFG.COGNITO_CLIENT_ID || !state.openClient) return err("ResourceNotFoundException");
      aud = body.ClientId;
      if (!actions[action]) return err("UnknownOperationException");
      return actions[action](body);
    }
    throw new Error("unexpected fetch " + url);
  };
  return state;
}

// One pretend Cognito for the whole run: it takes over fetch, so two of them would fight.
let shared;
export const sharedCognito = () => (shared ||= fakeCognito());

// Call the pretend Cognito directly, the way a stranger who knows the public client id could.
export const direct = async (action, body) => {
  const res = await fetch(`${API}/`, { method: "POST", headers: { "x-amz-target": `AWSCognitoIdentityProviderService.${action}` }, body: JSON.stringify({ ClientId: CFG.COGNITO_CLIENT_ID, ...body }) });
  return { ok: res.ok, data: await res.json() };
};

export const fakeAI = (reply) => ({ calls: [], async run(model, input) { this.calls.push({ model, input }); if (reply instanceof Error) throw reply; return { response: typeof reply === "function" ? reply(input) : reply }; } });

// A small but whole JPEG with a place hidden in it, the way a phone writes one.
const seg = (m, data) => [0xff, m, (data.length + 2) >> 8, (data.length + 2) & 255, ...data];
export const JPEG = new Uint8Array([0xff, 0xd8, ...seg(0xe0, Buffer.from("JFIF\0")), ...seg(0xe1, Buffer.from("Exif\0\0GPS-33.5427")), ...seg(0xfe, Buffer.from("a comment")),
  ...seg(0xdb, [1, 2, 3]), ...seg(0xda, [9]), 10, 0xff, 0x00, 11, 0xff, 0xd0, 12, 0xff, 0xd9, ...Buffer.from("trailing GPS")]);

// Made-up players. Real names never go in the repo.
export const SAMPLE_ROSTER = [
  { id: "sam-sample", first: "Sam", last: "Zzsample", grade: "7th grade" },
  { id: "pat-test", first: "Pat", last: "Zztest", grade: "8th grade" },
];
export const makeEnv = (extra = {}) => {
  const PHOTOS = memoryBucket();
  PHOTOS.put("team/roster.json", JSON.stringify({ players: SAMPLE_ROSTER }));
  return { ...CFG, ADMIN_EMAILS: "coach@example.com", PHOTOS, ASSETS: assets, AI: fakeAI("Hi!"), ...extra };
};

// A tiny browser: keeps cookies between requests.
export function browser(worker, env) {
  const jar = new Map();
  const call = async (path, init = {}) => {
    const headers = new Headers(init.headers || {});
    if (jar.size) headers.set("cookie", [...jar].map(([k, v]) => `${k}=${v}`).join("; "));
    if (init.method && init.method !== "GET" && !headers.has("origin")) headers.set("origin", SITE);
    const res = await worker.fetch(new Request(SITE + path, { ...init, headers, redirect: "manual" }), env);
    for (const c of res.headers.getSetCookie()) {
      const [kv] = c.split(";"); const i = kv.indexOf("="); const k = kv.slice(0, i), v = kv.slice(i + 1);
      if (!v || /Max-Age=0/.test(c)) jar.delete(k); else jar.set(k, v);
    }
    return res;
  };
  // Go through the whole sign-in: email, then the newest code "emailed" to that address.
  const lastCode = (cognito, email) => cognito.sent.filter((m) => m.to === email).at(-1)?.code;
  const signIn = async (cognito, email) => {
    await json("/auth/start", { email });
    let r = await json("/auth/verify", { code: lastCode(cognito, email.toLowerCase()) });
    let d = await r.clone().json();
    if (d.again) { r = await json("/auth/verify", { code: lastCode(cognito, email.toLowerCase()) }); }
    return r;
  };
  function json(path, body) { return jsonCall(path, body); }
  const jsonCall = (path, body) => call(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { call, signIn, json, jar, lastCode };
}
