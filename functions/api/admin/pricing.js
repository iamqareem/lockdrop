/**
 * Admin control of whole-roadmap prices.
 *
 * One row per roadmap: a single TON payment with the comment
 * "roadmap:<slug>" covers every drop attached to that path.
 */
import { json, fail, readJson } from "../../_lib/http.js";
import { isAdmin, rateLimit } from "../../_lib/auth.js";
import { query, execute } from "../../_lib/turso.js";
import { TON_ALLOWED_TOKENS } from "../../_lib/ton.js";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function normalise(body) {
  const roadmapSlug = String(body?.roadmapSlug || "").trim();
  const tokenSymbol = String(body?.tokenSymbol || "GRAM").trim().toUpperCase();
  const price = String(body?.price || "").trim();
  if (!SLUG.test(roadmapSlug)) return { error: "Choose a valid roadmap." };
  if (!TON_ALLOWED_TOKENS[tokenSymbol]) {
    return { error: "Only GRAM, USDT and USDC are accepted." };
  }
  const allowed = tokenSymbol === "GRAM" ? ["3", "5"] : ["8"];
  if (!allowed.includes(price)) {
    return {
      error:
        tokenSymbol === "GRAM"
          ? "The GRAM price must be 3 or 5."
          : "The price is 8 USDT or 8 USDC.",
    };
  }
  return { roadmapSlug, tokenSymbol, price };
}

const onRequestGet = async ({ request, env }) => {
  const limit = rateLimit(request, env, "admin-pricing-read", 60, 10 * 60 * 1000);
  if (!limit.ok) return fail("Too many requests. Try again later.", 429);
  if (!(await isAdmin(request, env))) return fail("Admin authorisation required.", 401);
  try {
    const rows = await query(
      env,
      "SELECT roadmap_slug, token_symbol, price, unlock_mode, updated_at FROM roadmap_pricing ORDER BY roadmap_slug"
    );
    return json({
      pricing: rows.map((row) => ({
        roadmapSlug: String(row.roadmap_slug),
        tokenSymbol: String(row.token_symbol),
        price: String(row.price),
        unlockMode: String(row.unlock_mode || "paid_pure"),
        updatedAt: String(row.updated_at || ""),
      })),
    });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Could not load path pricing.", 500);
  }
};

const onRequestPost = async ({ request, env }) => {
  const limit = rateLimit(request, env, "admin-pricing", 30, 60 * 60 * 1000);
  if (!limit.ok) return fail("Too many price changes. Try again later.", 429);
  if (!(await isAdmin(request, env))) return fail("Admin authorisation required.", 401);

  const body = await readJson(request);
  const values = normalise(body);
  if (values.error) return fail(values.error, 400);

  const updatedAt = new Date().toISOString();
  try {
    await execute(
      env,
      `INSERT INTO roadmap_pricing (roadmap_slug, token_symbol, price, unlock_mode, updated_at)
       VALUES (?, ?, ?, 'paid_pure', ?)
       ON CONFLICT(roadmap_slug) DO UPDATE SET
         token_symbol = excluded.token_symbol,
         price = excluded.price,
         unlock_mode = excluded.unlock_mode,
         updated_at = excluded.updated_at`,
      [values.roadmapSlug, values.tokenSymbol, values.price, updatedAt]
    );
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Could not save the path price.", 500);
  }
  return json({ ok: true, pricing: values });
};

const onRequestDelete = async ({ request, env }) => {
  const limit = rateLimit(request, env, "admin-pricing", 30, 60 * 60 * 1000);
  if (!limit.ok) return fail("Too many price changes. Try again later.", 429);
  if (!(await isAdmin(request, env))) return fail("Admin authorisation required.", 401);

  const url = new URL(request.url);
  const slug = String(url.searchParams.get("roadmapSlug") || "").trim();
  if (!SLUG.test(slug)) return fail("Choose a valid roadmap.", 400);
  try {
    await execute(env, "DELETE FROM roadmap_pricing WHERE roadmap_slug = ?", [slug]);
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Could not remove the path price.", 500);
  }
  return json({ ok: true, roadmapSlug: slug });
};

export { onRequestGet, onRequestPost, onRequestDelete };
