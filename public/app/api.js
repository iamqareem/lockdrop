/**
 * The backend gateway.
 *
 * These are the operations that cannot happen in the browser: sealing a
 * URL (which needs the master key) and releasing it (which needs a verified
 * TON payment). They run as Cloudflare Pages Functions.
 *
 * Everything the frontend *reads* goes straight to Turso instead; see
 * `drops.js` and `turso.js`.
 */

const BASE = "/api";

export class ApiError extends Error {
  constructor(message, status, payload) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.payload = payload;
  }
}

async function request(path, { method = "GET", body, headers = {} } = {}) {
  const init = { method, headers: { ...headers } };
  if (body !== undefined) {
    init.headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(`${BASE}${path}`, init);
  } catch (err) {
    throw new ApiError(
      err instanceof Error && err.name === "AbortError"
        ? "The request timed out."
        : "The gateway service could not be reached.",
      0,
      null
    );
  }

  const text = await res.text();
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { raw: text };
    }
  }

  if (!res.ok) {
    const message =
      (payload && (payload.error || payload.message)) ||
      `Request failed with status ${res.status}.`;
    throw new ApiError(message, res.status, payload);
  }

  return payload;
}

export const api = {
  config: () => request("/config"),

  createDrop: (body) => request("/drops", { method: "POST", body }),

  verify: (body) => request("/verify", { method: "POST", body }),

  unlock: (body) => request("/unlock", { method: "POST", body }),

  adminChallenge: () => request("/admin/challenge"),

  adminLogin: (body) =>
    request("/admin/login", { method: "POST", body }),

  adminCreateDrop: (body, session) =>
    request("/admin/drops", {
      method: "POST",
      body,
      headers: { "x-admin-session": session },
    }),

  adminDeleteDrop: (id, session) =>
    request(`/drops/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { "x-admin-session": session },
    }),

  adminListPricing: (session) =>
    request("/admin/pricing", {
      headers: { "x-admin-session": session },
    }),

  adminSetPricing: (body, session) =>
    request("/admin/pricing", {
      method: "POST",
      body,
      headers: { "x-admin-session": session },
    }),

  adminDeletePricing: (slug, session) =>
    request(`/admin/pricing?roadmapSlug=${encodeURIComponent(slug)}`, {
      method: "DELETE",
      headers: { "x-admin-session": session },
    }),
};
