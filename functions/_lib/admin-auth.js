/**
 * Admin challenge-response authentication.
 *
 * The server never holds the passphrase. It holds a key derived from it with
 * PBKDF2; the browser derives the same key, proves knowledge of it against a
 * one-time nonce, and receives a short-lived signed session. Only that opaque
 * session is kept in browser storage — never the passphrase or the key.
 */
export const SALT = "fossgram-admin-v1";
export const ITERATIONS = 210000;
export const SESSION_MS = 8 * 60 * 60 * 1000;
const NONCE_MS = 2 * 60 * 1000;

const encoder = new TextEncoder();

function b64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unb64url(text) {
  const normal = String(text).replace(/-/g, "+").replace(/_/g, "/");
  const pad = normal.length % 4 ? "=".repeat(4 - (normal.length % 4)) : "";
  return Uint8Array.from(atob(normal + pad), (c) => c.charCodeAt(0));
}

function equal(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function hmac(keyBytes, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

function readKey(env) {
  const raw = String(env.ADMIN_KEY || "").trim();
  if (!raw) return null;
  try {
    const key = unb64url(raw);
    return key.length === 32 ? key : null;
  } catch {
    return null;
  }
}

function randomHex(bytes = 16) {
  const out = [];
  for (const byte of crypto.getRandomValues(new Uint8Array(bytes))) {
    out.push(byte.toString(16).padStart(2, "0"));
  }
  return out.join("");
}

/** A self-authenticating nonce: no shared in-memory state across isolates. */
export async function makeNonce(env) {
  const key = readKey(env);
  if (!key) return null;
  const payload = `${Date.now()}.${randomHex()}`;
  const signature = b64url(await hmac(key, `nonce:${payload}`));
  return { nonce: `${payload}.${signature}`, expiresAt: Date.now() + NONCE_MS };
}

export async function verifyChallenge(env, nonce, proof) {
  const key = readKey(env);
  if (!key || !nonce || !proof) return false;
  const parts = String(nonce).split(".");
  if (parts.length !== 3) return false;
  const stamp = Number(parts[0]);
  if (!Number.isFinite(stamp) || Date.now() - stamp > NONCE_MS || stamp > Date.now() + 30000) {
    return false;
  }
  const expectedNonce = await hmac(key, `nonce:${parts[0]}.${parts[1]}`);
  if (!equal(expectedNonce, unb64url(parts[2]))) return false;
  const expectedProof = await hmac(key, `proof:${nonce}`);
  return equal(expectedProof, unb64url(proof));
}

export async function issueSession(env) {
  const key = readKey(env);
  if (!key) return null;
  const payload = b64url(
    encoder.encode(
      JSON.stringify({ v: 1, exp: Date.now() + SESSION_MS, r: randomHex(12) })
    )
  );
  const signature = b64url(await hmac(key, `session:${payload}`));
  return { session: `${payload}.${signature}`, expiresAt: Date.now() + SESSION_MS };
}

export async function verifySession(env, session) {
  const key = readKey(env);
  if (!key || !session) return false;
  const value = String(session);
  const dot = value.lastIndexOf(".");
  if (dot < 1) return false;
  const payload = value.slice(0, dot);
  const signature = value.slice(dot + 1);
  const expected = await hmac(key, `session:${payload}`);
  if (!equal(expected, unb64url(signature))) return false;
  try {
    const claims = JSON.parse(new TextDecoder().decode(unb64url(payload)));
    return claims.v === 1 && Number(claims.exp) > Date.now();
  } catch {
    return false;
  }
}

/** PBKDF2 derivation, shared by the browser and the rotation script. */
export async function deriveKey(passphrase) {
  const material = await crypto.subtle.importKey(
    "raw",
    encoder.encode(String(passphrase)),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: encoder.encode(SALT), iterations: ITERATIONS },
    material,
    256
  );
  return new Uint8Array(bits);
}

export function encodeKey(bytes) {
  return b64url(bytes);
}
