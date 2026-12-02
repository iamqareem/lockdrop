import { json } from "../_lib/http.js";
import { CATEGORY_RULES } from "../_lib/verify/categories.js";
import { TON_ALLOWED_TOKENS } from "../_lib/ton.js";
const onRequestGet = async ({ env }) => {
  const adsgramBlockId = (env.ADSGRAM_BLOCK_ID || "").trim();
  const monetagLink = (env.MONETAG_DIRECT_LINK || "").trim();
  const monetagZoneId = (env.MONETAG_ZONE_ID || "").trim();
  const monetagWebsiteZoneId = (env.MONETAG_WEBSITE_ZONE_ID || "").trim();
  return json({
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
    ads: {
      adsgramBlockId,
      monetagLink,
      monetagZoneId,
      monetagWebsiteZoneId
    },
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
