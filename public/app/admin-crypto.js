/**
 * Browser side of the admin challenge-response exchange.
 *
 * The passphrase is converted to a key here and never leaves the page. Only
 * an HMAC proof of a one-time nonce is sent to the server.
 */
const encoder = new TextEncoder();
const SALT = "fossgram-admin-v1";
const ITERATIONS = 210000;

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** PBKDF2-SHA256 → an HMAC key. Keep the result in memory only. */
export async function deriveAdminKey(passphrase) {
  if (!globalThis.crypto?.subtle) {
    throw new Error("This browser cannot derive a secure admin key.");
  }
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
  return crypto.subtle.importKey("raw", bits, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
}

/** Prove knowledge of the key for this nonce. */
export async function adminProof(key, nonce) {
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(`proof:${nonce}`));
  return base64url(new Uint8Array(signature));
}
