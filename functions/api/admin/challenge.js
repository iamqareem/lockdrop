/**
 * GET /api/admin/challenge — a one-time nonce for the login proof.
 * The nonce is self-authenticating, so no shared state is needed between
 * Workers isolates, and it expires quickly.
 */
import { json, fail } from "../../_lib/http.js";
import { rateLimit } from "../../_lib/auth.js";
import { makeNonce } from "../../_lib/admin-auth.js";

export const onRequestGet = async ({ request, env }) => {
  const limit = rateLimit(request, env, "admin-challenge", 10, 10 * 60 * 1000);
  if (!limit.ok) {
    return fail("Too many attempts. Try again later.", 429, {
      retryAfter: limit.retryAfter,
    });
  }
  const challenge = await makeNonce(env);
  if (!challenge) return fail("Admin access is not configured.", 503);
  return json(challenge);
};
