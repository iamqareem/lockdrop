/**
 * Monetag postback endpoint.
 *
 * Configure this URL in the Monetag dashboard for the main rewarded zone:
 *   https://drops.ugaplex.com/api/ads/postback?secret=<ADS_POSTBACK_SECRET>
 *     &ymid={ymid}&event_type={event_type}
 *     &reward_event_type={reward_event_type}&zone_id={zone_id}
 *     &sub_zone_id={sub_zone_id}&request_var={request_var}
 *
 * Only `valued` events are recorded. Monetag retries until it gets a 2xx,
 * so unknown/unvalued events are acknowledged and ignored rather than
 * rejected. The `ymid` is the server task id created by /api/unlock.
 */
import { json, fail, methodNotAllowed } from "../../_lib/http.js";
import { query, execute } from "../../_lib/turso.js";
import {
  requiresPostback,
  valuedPostback,
  secretMatches
} from "../../_lib/ads.js";

const onRequestGet = async ({ request, env }) => {
  if (!requiresPostback(env)) {
    return fail("Postback verification is not configured.", 503);
  }

  const params = new URL(request.url).searchParams;
  if (!secretMatches(params.get("secret"), env.ADS_POSTBACK_SECRET)) {
    return fail("Invalid postback secret.", 401);
  }

  // Acknowledge everything so Monetag stops retrying; only valued events
  // can unlock anything.
  if (!valuedPostback(params)) return json({ ok: true, ignored: true });

  const taskId = String(params.get("ymid") || "").trim();
  if (!taskId) return json({ ok: true, ignored: true });

  const rows = await query(
    env,
    "SELECT id FROM ad_tasks WHERE id = ? LIMIT 1",
    [taskId]
  ).catch(() => []);
  if (!rows.length) return json({ ok: true, ignored: true });

  await execute(
    env,
    "UPDATE ad_tasks SET verified = 1 WHERE id = ? AND verified = 0",
    [taskId]
  ).catch(() => void 0);

  return json({ ok: true });
};

export { onRequestGet, methodNotAllowed };
