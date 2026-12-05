/**
 * POST /api/admin/login — exchange a proof for a short-lived session.
 *
 * The browser never sends the passphrase or the derived key: it proves
 * knowledge by HMAC-ing the one-time nonce with the derived key.
 */
import { json, fail, readJson } from "../../_lib/http.js";
import { rateLimit } from "../../_lib/auth.js";
import { verifyChallenge, issueSession } from "../../_lib/admin-auth.js";

export const onRequestPost = async ({ request, env }) => {
  const limit = rateLimit(request, env, "admin-login", 10, 10 * 60 * 1000);
  if (!limit.ok) {
    return fail("Too many attempts. Try again later.", 429, {
      retryAfter: limit.retryAfter,
    });
  }
  const body = await readJson(request);
  const ok = await verifyChallenge(env, body?.nonce, body?.proof);
  if (!ok) return fail("That passphrase was rejected.", 401);
  const session = await issueSession(env);
  if (!session) return fail("Admin access is not configured.", 503);
  return json(session);
};
