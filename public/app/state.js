/**
 * The shared store — cross-cutting state only.
 *
 * Each service owns its own state (`services/<name>/state.js`); what lives
 * here is what the shell and more than one service genuinely share: the
 * wallet session, the theme, and which config endpoints have answered.
 */

/**
 * Storage can be unavailable or throw in embedded WebViews (notably Telegram
 * Desktop). A failed read must never stop the module graph from evaluating.
 */
export function storageGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function storageSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage is a preference, not a requirement */
  }
}

export const state = {
  walletAddress: "",
  connecting: false,
  walletError: "",
  /** The connected wallet, offered as the default payout address. */
  sellerWallet: "",

  isDarkMode: (storageGet("lockdrop_dark_mode") ?? "true") === "true",

  /** True when the direct Turso read path is configured. */
  tursoReady: false,
};

const listeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notify() {
  for (const fn of listeners) fn(state);
}

export function setState(patch) {
  Object.assign(state, patch);
  notify();
}

/** Keep the mobile browser chrome in the same palette as the shell. */
export function paintThemeMeta(enabled) {
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
    const forDark = (meta.getAttribute("media") || "").includes("dark");
    meta.setAttribute("content", forDark === enabled ? "#0a1220" : "#f3f7fb");
  });
}

export function setDarkMode(enabled) {
  state.isDarkMode = enabled;
  storageSet("lockdrop_dark_mode", String(enabled));
  document.documentElement.classList.toggle("dark", enabled);
  document.documentElement.classList.toggle("light", !enabled);
  paintThemeMeta(enabled);
  notify();
}
