import { json } from "../_lib/http.js";
import { query } from "../_lib/turso.js";
import { CATEGORY_RULES } from "../_lib/verify/categories.js";
import { TON_ALLOWED_TOKENS } from "../_lib/ton.js";
const onRequestGet = async ({ env }) => {
  const monetagLink = (env.MONETAG_DIRECT_LINK || "").trim();
  /*
   * Optional whole-roadmap prices. The table is admin-managed; a missing
   * table or a dead database must never take the rest of the config down.
   */
  const roadmapPrices = {};
  try {
    const rows = await query(
      env,
      "SELECT roadmap_slug, token_symbol, price FROM roadmap_pricing"
    );
    for (const row of rows) {
      roadmapPrices[String(row.roadmap_slug)] = {
        tokenSymbol: String(row.token_symbol),
        price: String(row.price),
      };
    }
  } catch {
    /* no path pricing configured yet */
  }
  return json({
    roadmapPrices,
    categories: CATEGORY_RULES.map((rule) => ({
      id: rule.id,
      label: rule.label,
      hint: rule.hint,
      specific: rule.specific
    })),
    tonWallet: (env.TON_WALLET_ADDRESS || "").trim(),
    /**
     * Flat TON prices: 5 GRAM, or 8 USDT / 8 USDC per unlock.
     */
    tonPrices: {
      GRAM: "5",
      USDT: "8",
      USDC: "8"
    },
    /** Per-roadmap GRAM prices the API accepts (e.g. FreeBSD at 3). */
    gramPrices: ["3", "5"],
    tonTokens: Object.keys(TON_ALLOWED_TOKENS),
    ads: { monetagLink },
    adminConfigured: Boolean((env.ADMIN_TOKEN || "").trim()),
    features: {
      ai: Boolean(env.AI),
      openrouter: Boolean((env.OPENROUTER_API_KEY || "").trim())
    }
  });
};
export {
  onRequestGet
};
