/** Rewarded-ad providers. No SDK is loaded until an ad is actually requested. */
import { getConfig } from "./config.js";

const MONETAG_TMA_SDK = "https://libtl.com/sdk.js";
const MONETAG_WEB_SDK = "https://publishers.monetag.com/sdk.js";

export function isTelegramContext() {
  return Boolean(window.Telegram?.WebApp?.initData);
}

export function adsgramBlockId() {
  return getConfig().ads?.adsgramBlockId ?? "";
}

export function monetagLink() {
  return getConfig().ads?.monetagLink ?? "";
}

export function monetagZoneId() {
  return String(getConfig().ads?.monetagZoneId ?? "").trim();
}

/** Website zone from Monetag's normal Website setup. */
export function monetagWebsiteZoneId() {
  return String(getConfig().ads?.monetagWebsiteZoneId ?? "").trim();
}

/**
 * Pick the zone and SDK for the current context. Telegram Mini App prefers
 * the TMA zone; the browser uses the Website zone. Either one alone works.
 */
function monetagSetup() {
  const tma = monetagZoneId();
  const web = monetagWebsiteZoneId();
  if (isTelegramContext() && tma) return { zone: tma, sdk: MONETAG_TMA_SDK };
  if (web) return { zone: web, sdk: MONETAG_WEB_SDK };
  if (tma) return { zone: tma, sdk: MONETAG_TMA_SDK };
  return null;
}

export function hasAdsgram() {
  return Boolean(adsgramBlockId());
}

/** True when a Monetag rewarded zone is configured for this context. */
export function hasMonetagReward() {
  return Boolean(monetagSetup());
}

export function hasMonetag() {
  return Boolean(monetagLink()) || hasMonetagReward();
}

/** Loads the Monetag SDK for the chosen zone and returns its show handler. */
async function monetagHandler(zone, sdkUrl) {
  const name = `show_${zone}`;
  if (typeof window[name] === "function") return window[name];

  await new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-monetag-zone="${zone}"]`);
    if (existing) {
      const check = () => (typeof window[name] === "function" ? resolve() : reject(new Error("SDK unavailable")));
      if (typeof window[name] === "function") return resolve();
      existing.addEventListener("load", check, { once: true });
      existing.addEventListener("error", check, { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = sdkUrl;
    script.async = true;
    script.dataset.monetagZone = zone;
    script.dataset.zone = zone;
    script.dataset.sdk = name;
    script.onload = () =>
      typeof window[name] === "function" ? resolve() : reject(new Error("SDK did not register its handler"));
    script.onerror = () => reject(new Error("SDK failed to load"));
    document.head.appendChild(script);
  });

  return window[name];
}

/**
 * Shows a Monetag rewarded interstitial. Resolves `{ completed, provider }`
 * only when Monetag confirms a valued event; an early close or a failed
 * verification is not a reward.
 */
export async function runMonetagReward({ ymid } = {}) {
  const setup = monetagSetup();
  if (!setup) return { completed: false, provider: "none" };
  try {
    const show = await monetagHandler(setup.zone, setup.sdk);
    const result = await show({
      type: "end",
      ymid: ymid || `drop-${Date.now()}`,
      requestVar: "drop_unlock",
    });
    return { completed: result?.reward_event_type === "valued", provider: "monetag" };
  } catch {
    return { completed: false, provider: "monetag" };
  }
}

const ADSGRAM_SDK = "https://sad.adsgram.ai/js/sad.min.js";

/** Adsgram is loaded only when a user asks for a rewarded ad. */
async function loadAdsgram() {
  if (window.Adsgram) return;
  await new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-adsgram-sdk="true"]');
    if (existing) {
      existing.addEventListener("load", resolve, { once: true });
      existing.addEventListener("error", reject, { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = ADSGRAM_SDK;
    script.async = true;
    script.dataset.adsgramSdk = "true";
    script.onload = resolve;
    script.onerror = reject;
    document.head.appendChild(script);
  });
}

/**
 * Runs the Adsgram rewarded video. Resolves to `{ completed, provider }`.
 */
export async function runAdsgramReward() {
  if (!hasAdsgram()) return { completed: false, provider: "none" };
  try {
    await loadAdsgram();
    const controller = window.Adsgram.init({ blockId: adsgramBlockId() });
    const result = await controller.show();
    return { completed: Boolean(result && result.done), provider: "adsgram" };
  } catch {
    return { completed: false, provider: "adsgram" };
  }
}
