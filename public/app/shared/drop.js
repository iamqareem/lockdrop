/**
 * Shared drop shape.
 *
 * This module is imported by BOTH the browser and the Cloudflare Functions.
 * The browser fetches the feed straight from Turso, so the two sides must
 * agree on the exact column list and the exact projection — otherwise the
 * two data paths would drift.
 *
 * It lives under `public/` because that is the only directory Cloudflare
 * Pages serves statically; the Functions bundle reaches it with a relative
 * import.
 */

/** The public columns of the `drops` table, in query order. */
export const PUBLIC_DROP_COLUMNS = [
  "id",
  "title",
  "summary",
  "category_id",
  "category",
  "seller_wallet",
  "token_address",
  "token_symbol",
  "token_decimals",
  "price",
  "unlock_mode",
  "verdict",
  "verdict_reason",
  "verdict_score",
  "verdict_source",
  "is_admin_ad",
  "status",
  "created_at",
  "roadmap_slug",
  "step_slug",
];

/**
 * Projects a `drops` row into the public shape the UI consumes.
 *
 * The sealed URL lives in a separate `drop_secrets` table and is never part
 * of this projection — a browser holding a read-only Turso token cannot
 * reach it at all.
 */
export function toPublicDrop(row) {
  return {
    id: String(row.id),
    title: String(row.title),
    summary: String(row.summary ?? ""),
    categoryId: String(row.category_id),
    category: String(row.category),
    sellerWallet: String(row.seller_wallet),
    tokenAddress: String(row.token_address),
    tokenSymbol: String(row.token_symbol),
    tokenDecimals: Number(row.token_decimals),
    price: String(row.price),
    unlockMode: String(row.unlock_mode),
    verdict: String(row.verdict ?? "Checked"),
    verdictReason: String(row.verdict_reason ?? ""),
    verdictScore: Number(row.verdict_score ?? 0),
    verdictSource: String(row.verdict_source ?? "heuristic"),
    isAdminAd: Boolean(Number(row.is_admin_ad ?? 0)),
    status: String(row.status ?? "active"),
    createdAt: String(row.created_at),
    roadmapSlug: String(row.roadmap_slug ?? ""),
    stepSlug: String(row.step_slug ?? ""),
  };
}
