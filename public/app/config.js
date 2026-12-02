/**
 * Runtime configuration.
 *
 * Two independent sources, so that neither one can take the app down:
 *
 *   public/turso.json  — the read-only Turso config. The feed comes from
 *                         here and works even with no backend at all.
 *   /api/config        — runtime settings (ads, TON prices, feature flags).
 *                         Its absence only disables those extras.
 */

let gatewayConfig = null;
let gatewayAvailable = false;
let pending = null;

const FALLBACK = {
  categories: [],
  tonWallet: "",
  tonPrices: { GRAM: "5", USDT: "8", USDC: "8" },
  gramPrices: ["3", "5"],
  tonTokens: ["GRAM", "USDT", "USDC"],
  ads: { adsgramBlockId: "", monetagLink: "", monetagZoneId: "", monetagWebsiteZoneId: "" },
  adminConfigured: false,
  features: { ai: false, openrouter: false },
};

/**
 * Loads the runtime config. Never throws: a missing gateway only disables
 * the extras, while the feed keeps working.
 */
export async function loadConfig(force = false) {
  if (gatewayConfig && !force) return gatewayConfig;
  if (pending && !force) return pending;

  pending = fetch("/api/config")
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      gatewayConfig = data ? { ...FALLBACK, ...data } : { ...FALLBACK };
      gatewayAvailable = Boolean(data);
      pending = null;
      return gatewayConfig;
    })
    .catch(() => {
      pending = null;
      gatewayConfig = { ...FALLBACK };
      gatewayAvailable = false;
      return gatewayConfig;
    });

  return pending;
}

export function getConfig() {
  return gatewayConfig ?? { ...FALLBACK };
}
