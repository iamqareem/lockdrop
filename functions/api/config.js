import { json } from "../_lib/http.js";
import { CATEGORY_RULES } from "../_lib/verify/categories.js";
import { FEE_TIERS } from "../_lib/tiers.js";
import { TON_ALLOWED_TOKENS } from "../_lib/ton.js";
const onRequestGet = async ({ env }) => {
  const escrowAddress = (env.ESCROW_ADDRESS || "").trim();
  const adsgramBlockId = (env.ADSGRAM_BLOCK_ID || "").trim();
  const monetagLink = (env.MONETAG_DIRECT_LINK || "").trim();
  return json({
    categories: CATEGORY_RULES.map((rule) => ({
      id: rule.id,
      label: rule.label,
      hint: rule.hint,
      specific: rule.specific
    })),
    escrowAddress,
    polygonRpc: (env.POLYGON_RPC_URL || "").trim() || null,
    tonWallet: (env.TON_WALLET_ADDRESS || "").trim(),
    /**
     * Flat TON prices: 5 GRAM, or 8 USDT / 8 USDC per unlock.
     */
    tonPrices: {
      GRAM: "5",
      USDT: "8",
      USDC: "8"
    },
    tonTokens: Object.keys(TON_ALLOWED_TOKENS),
    /**
     * The fee each unlock mode is sold at, mirroring the contract's Tier enum.
     * `paid_ad` is the standard tier, `paid_pure` the premium tier.
     */
    feeTiers: Object.fromEntries(
      Object.entries(FEE_TIERS).map(([mode, tier]) => [
        mode,
        tier ? { tier: tier.tier, bps: tier.bps, label: tier.label } : null
      ])
    ),
    ads: {
      adsgramBlockId,
      monetagLink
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
