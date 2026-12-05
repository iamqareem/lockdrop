/**
 * Admin service state.
 *
 * Owned by the admin service alone. Only an opaque, short-lived session is
 * stored in sessionStorage — never the passphrase or its derived key.
 */
const STORAGE_KEY = "lockdrop_admin_session";

/** sessionStorage is unavailable in some embedded WebViews. */
function readSession() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY) || "";
    if (!raw) return null;
    const saved = JSON.parse(raw);
    const expiresAt = Number(saved.expiresAt);
    if (!saved.session || !expiresAt || expiresAt <= Date.now()) {
      sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return { session: String(saved.session), expiresAt };
  } catch {
    return null;
  }
}

const restored = readSession();

export const adminState = {
  /** Signed session issued after challenge-response. */
  session: restored?.session ?? "",
  sessionUntil: restored?.expiresAt ?? 0,
  /** Restored from storage, then re-probed on the first render. */
  unlocked: Boolean(restored),
  /** The admin service's own list of drops, independent of the feed's. */
  drops: [],
  /** Whole-roadmap prices, owned by this service. */
  pricing: [],
};

export function setAdminSession(session, expiresAt) {
  adminState.session = String(session || "");
  adminState.sessionUntil = Number(expiresAt) || 0;
  adminState.unlocked = Boolean(adminState.session && adminState.sessionUntil > Date.now());
  try {
    if (adminState.unlocked) {
      sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ session: adminState.session, expiresAt: adminState.sessionUntil })
      );
    } else {
      sessionStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    /* a lost session only means logging in again */
  }
}

export function clearAdminSession() {
  setAdminSession("", 0);
}
