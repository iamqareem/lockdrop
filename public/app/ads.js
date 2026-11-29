/** Rewarded-ad providers. No SDK is loaded until an ad is actually requested. */
import { getConfig } from "./config.js";

const MONETAG_SDK = "https://libtl.com/sdk.js";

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

export function hasAdsgram() {
  return Boolean(adsgramBlockId());
}

/** True when a Monetag rewarded zone is configured. */
export function hasMonetagReward() {
  return Boolean(monetagZoneId());
}

export function hasMonetag() {
  return Boolean(monetagLink()) || hasMonetagReward();
}

/** Loads the Monetag TMA SDK for a zone and returns its show handler. */
async function monetagHandler(zone) {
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
    script.src = MONETAG_SDK;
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
  const zone = monetagZoneId();
  if (!zone) return { completed: false, provider: "none" };
  try {
    const show = await monetagHandler(zone);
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

/**
 * Runs the Adsgram rewarded video. Resolves to `{ completed, provider }`.
 */
export async function runAdsgramReward() {
  if (!hasAdsgram() || !window.Adsgram) {
    return { completed: false, provider: "none" };
  }
  try {
    const controller = window.Adsgram.init({ blockId: adsgramBlockId() });
    const result = await controller.show();
    return { completed: Boolean(result && result.done), provider: "adsgram" };
  } catch {
    return { completed: false, provider: "adsgram" };
  }
}
