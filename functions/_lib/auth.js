import { clientIp } from "./http.js";
import { verifySession } from "./admin-auth.js";

/**
 * Admin authorisation is a signed, short-lived session issued after a
 * challenge-response exchange. The passphrase and its derived key are never
 * sent with ordinary API calls.
 */
async function isAdmin(request, env) {
  const session = request.headers.get("x-admin-session") || "";
  if (!session) return false;
  return verifySession(env, session);
}

const buckets = /* @__PURE__ */ new Map();
function rateLimit(request, env, bucket, limit, windowMs) {
  const key = `${bucket}:${clientIp(request)}`;
  const now = Date.now();
  const entry = buckets.get(key);
  if (!entry || entry.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, remaining: limit - 1, retryAfter: 0 };
  }
  if (entry.count >= limit) {
    return {
      ok: false,
      remaining: 0,
      retryAfter: Math.ceil((entry.resetAt - now) / 1e3)
    };
  }
  entry.count += 1;
  return { ok: true, remaining: limit - entry.count, retryAfter: 0 };
}
function pruneBuckets(now = Date.now()) {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}
export {
  isAdmin,
  pruneBuckets,
  rateLimit
};
