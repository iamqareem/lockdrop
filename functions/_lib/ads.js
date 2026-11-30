/** Helpers for Monetag rewarded-ad postback verification. */

/** Postback verification is opt-in until the secret is configured. */
export function requiresPostback(env) {
  return Boolean(String(env?.ADS_POSTBACK_SECRET || "").trim());
}

/** Monetag sends reward_event_type=valued for a paid, confirmed event. */
export function valuedPostback(params) {
  const value = String(params?.get?.("reward_event_type") || "").toLowerCase();
  return value === "valued";
}

/** Compare the shared secret without early exit. */
export function secretMatches(got, expected) {
  const a = String(got || "");
  const b = String(expected || "");
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
