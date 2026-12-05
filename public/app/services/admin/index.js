/**
 * Admin service.
 *
 * The old build compared an entered PIN against hard-coded values, which
 * made it public. Now the passphrase is proved against a one-time challenge;
 * only a short-lived signed session is kept, and every privileged call is
 * authorised on the server.
 *
 * This service owns its state (`./state.js`), its markup and its API calls.
 * Nothing outside imports it except the composition root, which only wires
 * it to a route.
 */
import { api } from "../../api.js";
import { listDrops } from "../../drops.js";
import { renderShell } from "../../core/shell.js";
import { defineService } from "../../core/service.js";
import { brandMark, icon } from "../../icons.js";
import { CATEGORIES } from "../../categories.js";
import { escapeHtml, timeAgo, formatPrice, verdictClass } from "../../util.js";
import { loadManifest, roadmaps } from "../roadmap/index.js";
import { deriveAdminKey, adminProof } from "../../admin-crypto.js";
import { adminState, setAdminSession, clearAdminSession } from "./state.js";

/** Probe once per page load; sessionStorage alone is not proof of access. */
let sessionChecked = false;

const TOKENS = ["GRAM", "USDT", "USDC"];

async function probeSession(session) {
  try {
    const res = await fetch("/api/admin/check", {
      headers: { "x-admin-session": session },
    });
    return res.ok;
  } catch {
    return false;
  }
}

function isAuthError(err) {
  return /authoris|authoriz|401|passphrase|session/i.test(err instanceof Error ? err.message : "");
}

function loginHtml() {
  return `
    <div class="narrow panel stack">
      <div>
        <h1 class="panel-title">Admin access</h1>
        <p class="muted tiny admin-note">
          Enter the admin passphrase to manage platform drops and path pricing.
          It is proved against a one-time challenge and is never stored here.
        </p>
      </div>
      <form id="adminLoginForm" class="stack-sm">
        <input id="adminPassphraseInput" type="password" required placeholder="Admin passphrase"
          class="input mono" autocomplete="current-password" />
        <div id="adminLoginError" class="alert alert-error hidden">That passphrase was rejected.</div>
        <button type="submit" class="btn btn-primary btn-block">Open the dashboard</button>
      </form>
    </div>`;
}

function rowsHtml(drops) {
  if (!drops.length) return `<div class="empty">No drops published yet.</div>`;
  return `
    <table class="data">
      <thead>
        <tr>
          <th>Title</th>
          <th>Category</th>
          <th>Verdict</th>
          <th>Price</th>
          <th>Created</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        ${drops
          .map(
            (drop) => `
          <tr>
            <td>
              <div class="admin-row-title">${escapeHtml(drop.title)}</div>
              <div class="tiny subtle mono">${escapeHtml(drop.id)}</div>
            </td>
            <td>
              <span class="admin-category">
                ${brandMark(drop.categoryId, "", 16)}
                ${escapeHtml(drop.category)}
              </span>
            </td>
            <td><span class="${verdictClass(drop.verdict)}"><span class="verdict-dot"></span>${escapeHtml(
              drop.verdict
            )}</span></td>
            <td class="mono">${escapeHtml(
              drop.unlockMode === "free_ad" || drop.isAdminAd
                ? "Free"
                : formatPrice(drop.price, drop.tokenSymbol)
            )}</td>
            <td class="tiny subtle">${escapeHtml(timeAgo(drop.createdAt))}</td>
            <td class="admin-actions">
              <a href="#/drop/${escapeHtml(drop.id)}" class="btn btn-secondary tiny">Open</a>
              <button type="button" class="btn btn-secondary tiny" data-delete="${escapeHtml(
                drop.id
              )}">Delete</button>
            </td>
          </tr>`
          )
          .join("")}
      </tbody>
    </table>`;
}

function stepOptions(roadmap) {
  if (!roadmap) return `<option value="">No path selected</option>`;
  return (roadmap.steps ?? [])
    .map(
      (step) =>
        `<option value="${escapeHtml(step.slug)}">${escapeHtml(step.title)}</option>`
    )
    .join("");
}

function priceOptions(token, selected = "") {
  const values = token === "GRAM" ? ["3", "5"] : ["8"];
  return values
    .map(
      (v) =>
        `<option value="${v}"${v === selected ? " selected" : ""}>${v}</option>`
    )
    .join("");
}

function pricingRowsHtml(pricing, catalog) {
  if (!catalog.length) return `<div class="empty">No paths in the catalog.</div>`;
  const bySlug = new Map(pricing.map((p) => [p.roadmapSlug, p]));
  return `
    <table class="data">
      <thead>
        <tr>
          <th>Path</th>
          <th>Current</th>
          <th>Set price</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        ${catalog
          .map((roadmap) => {
            const current = bySlug.get(roadmap.slug);
            const token = current?.tokenSymbol ?? "GRAM";
            return `
          <tr>
            <td>
              <div class="admin-row-title">${escapeHtml(roadmap.title)}</div>
              <div class="tiny subtle mono">${escapeHtml(roadmap.slug)}</div>
            </td>
            <td class="mono">${
              current
                ? `${escapeHtml(current.price)} ${escapeHtml(current.tokenSymbol)}`
                : "—"
            }</td>
            <td>
              <span class="admin-price-row">
                <select class="select admin-price-token" data-slug="${escapeHtml(roadmap.slug)}"
                  aria-label="Token for ${escapeHtml(roadmap.title)}">
                  ${TOKENS.map(
                    (t) =>
                      `<option value="${t}"${t === token ? " selected" : ""}>${t}</option>`
                  ).join("")}
                </select>
                <select class="select admin-price-value" data-slug="${escapeHtml(roadmap.slug)}"
                  aria-label="Price for ${escapeHtml(roadmap.title)}">
                  ${priceOptions(token, current?.price ?? "5")}
                </select>
              </span>
            </td>
            <td class="admin-actions">
              <button type="button" class="btn btn-secondary tiny" data-price-save="${escapeHtml(
                roadmap.slug
              )}">Save</button>
              ${
                current
                  ? `<button type="button" class="btn btn-ghost tiny" data-price-clear="${escapeHtml(
                      roadmap.slug
                    )}">Clear</button>`
                  : ""
              }
            </td>
          </tr>`;
          })
          .join("")}
      </tbody>
    </table>`;
}

function dashboardHtml(drops, pricing, catalog) {
  return `
    <div class="stack">
      <div class="row admin-head">
        <div>
          <h1 class="feed-title">Platform dashboard</h1>
          <p class="feed-subtitle">Publish drops and set whole-path prices.</p>
        </div>
        <div class="btn-row">
          <button id="adminLogoutBtn" type="button" class="btn btn-secondary">Exit</button>
        </div>
      </div>

      <div class="panel stack">
        <h2 class="panel-title admin-section">Publish a drop</h2>
        <form id="adminAdForm" class="stack">
          <div class="grid-2">
            <div class="field">
              <label for="adTitle">Title</label>
              <input id="adTitle" type="text" required maxlength="120" class="input"
                placeholder="e.g. Git fundamentals" />
            </div>
            <div class="field">
              <label for="adCategory">Category</label>
              <select id="adCategory" class="select">
                ${CATEGORIES.map(
                  (c) => `<option value="${c.id}">${escapeHtml(c.label)}</option>`
                ).join("")}
              </select>
            </div>
          </div>
          <div class="grid-2">
            <div class="field">
              <label for="adRoadmap">Learning path</label>
              <select id="adRoadmap" class="select">
                <option value="">Standalone drop</option>
                ${catalog
                  .map(
                    (r) =>
                      `<option value="${escapeHtml(r.slug)}">${escapeHtml(r.title)}</option>`
                  )
                  .join("")}
              </select>
            </div>
            <div class="field">
              <label for="adStep">Path step</label>
              <select id="adStep" class="select">${stepOptions(null)}</select>
            </div>
          </div>
          <div class="field">
            <label for="adUrl">Target link</label>
            <input id="adUrl" type="url" required class="input mono"
              placeholder="https://…" />
          </div>
          <div class="grid-3">
            <div class="field">
              <label for="adUnlockMode">Unlock</label>
              <select id="adUnlockMode" class="select">
                <option value="free_ad">Free</option>
                <option value="paid_pure">Paid</option>
                <option value="paid_ad">Paid or sponsored</option>
              </select>
            </div>
            <div class="field">
              <label for="adToken">Token</label>
              <select id="adToken" class="select">
                ${TOKENS.map((t) => `<option value="${t}">${t}</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <label for="adPrice">Price</label>
              <select id="adPrice" class="select">${priceOptions("GRAM", "5")}</select>
            </div>
          </div>
          <div id="adminAdError" class="alert alert-error hidden"></div>
          <button type="submit" class="btn btn-primary">Publish</button>
        </form>
      </div>

      <div class="panel stack">
        <h2 class="panel-title admin-section">Whole-path prices</h2>
        <p class="muted tiny admin-note">
          One payment unlocks every drop in the path. Each drop keeps its own price
          for visitors who prefer one at a time.
        </p>
        <div class="table-wrap" id="adminPricingTable">${pricingRowsHtml(
          pricing,
          catalog
        )}</div>
        <div id="adminPricingError" class="alert alert-error hidden"></div>
      </div>

      <div class="stack-sm">
        <h2 class="panel-title admin-section">All drops</h2>
        <div class="table-wrap" id="adminTable">${rowsHtml(drops)}</div>
      </div>
    </div>`;
}

async function renderAdmin() {
  if (adminState.session && !sessionChecked) {
    sessionChecked = true;
    if (!(await probeSession(adminState.session))) clearAdminSession();
  }

  if (!adminState.unlocked) {
    renderShell("admin", loginHtml());
    document.getElementById("adminLoginForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const passphrase = document.getElementById("adminPassphraseInput").value;
      const btn = e.currentTarget.querySelector('button[type="submit"]');
      if (btn) btn.disabled = true;
      try {
        // Derive locally, prove against a one-time nonce, then keep only the
        // signed session the server returns.
        const key = await deriveAdminKey(passphrase);
        const challenge = await api.adminChallenge();
        const proof = await adminProof(key, challenge.nonce);
        const result = await api.adminLogin({ nonce: challenge.nonce, proof });
        sessionChecked = true;
        setAdminSession(result.session, result.expiresAt);
        await renderAdmin();
      } catch {
        document.getElementById("adminLoginError")?.classList.remove("hidden");
        if (btn) btn.disabled = false;
      }
    });
    return;
  }

  await loadManifest();
  const catalog = roadmaps();
  renderShell("admin", dashboardHtml(adminState.drops, adminState.pricing, catalog));
  await Promise.all([refreshAdminTable(), refreshPricing()]);

  document.getElementById("adminLogoutBtn")?.addEventListener("click", () => {
    clearAdminSession();
    sessionChecked = false;
    void renderAdmin();
  });

  const adRoadmap = document.getElementById("adRoadmap");
  const adStep = document.getElementById("adStep");
  adRoadmap?.addEventListener("change", () => {
    const roadmap = catalog.find((r) => r.slug === adRoadmap.value);
    if (adStep) adStep.innerHTML = stepOptions(roadmap);
  });

  document.getElementById("adToken")?.addEventListener("change", (e) => {
    const value = document.getElementById("adPrice");
    if (value) value.innerHTML = priceOptions(e.target.value, "5");
  });

  document.getElementById("adminAdForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errorEl = document.getElementById("adminAdError");
    errorEl.classList.add("hidden");
    const payload = {
      title: document.getElementById("adTitle").value.trim(),
      categoryId: document.getElementById("adCategory").value,
      url: document.getElementById("adUrl").value.trim(),
      roadmapSlug: document.getElementById("adRoadmap").value,
      stepSlug: document.getElementById("adStep").value,
      unlockMode: document.getElementById("adUnlockMode").value,
      tokenSymbol: document.getElementById("adToken").value,
      price: document.getElementById("adPrice").value,
    };
    const btn = e.currentTarget.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    try {
      await api.adminCreateDrop(payload, adminState.session);
      document.getElementById("adminAdForm").reset();
      if (adStep) adStep.innerHTML = stepOptions(null);
      await refreshAdminTable();
    } catch (err) {
      if (isAuthError(err)) return lockOut();
      errorEl.textContent = err instanceof Error ? err.message : "Could not publish the drop.";
      errorEl.classList.remove("hidden");
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  document.querySelectorAll("[data-delete]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-delete");
      if (!id) return;
      if (!window.confirm("Delete this drop? Its sealed link will be lost.")) return;
      btn.disabled = true;
      try {
        await api.adminDeleteDrop(id, adminState.session);
        adminState.drops = adminState.drops.filter((d) => d.id !== id);
        await refreshAdminTable();
      } catch (err) {
        if (isAuthError(err)) return lockOut();
        btn.disabled = false;
        const errorEl = document.getElementById("adminAdError");
        if (errorEl) {
          errorEl.textContent = err instanceof Error ? err.message : "Could not delete the drop.";
          errorEl.classList.remove("hidden");
        }
      }
    });
  });

  bindPricing();
}

function lockOut() {
  clearAdminSession();
  sessionChecked = false;
  void renderAdmin();
}

function showPricingError(message) {
  const el = document.getElementById("adminPricingError");
  if (!el) return;
  el.textContent = message;
  el.classList.remove("hidden");
}

function bindPricing() {
  const table = document.getElementById("adminPricingTable");
  table?.querySelectorAll(".admin-price-token").forEach((select) => {
    select.addEventListener("change", () => {
      const slug = select.getAttribute("data-slug");
      const value = table.querySelector(`.admin-price-value[data-slug="${slug}"]`);
      if (value) value.innerHTML = priceOptions(select.value, "5");
    });
  });

  table?.querySelectorAll("[data-price-save]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const slug = btn.getAttribute("data-price-save");
      const tokenSymbol = table.querySelector(`.admin-price-token[data-slug="${slug}"]`)?.value;
      const price = table.querySelector(`.admin-price-value[data-slug="${slug}"]`)?.value;
      if (!slug || !tokenSymbol || !price) return;
      btn.disabled = true;
      try {
        await api.adminSetPricing({ roadmapSlug: slug, tokenSymbol, price }, adminState.session);
        await refreshPricing();
      } catch (err) {
        if (isAuthError(err)) return lockOut();
        showPricingError(err instanceof Error ? err.message : "Could not save the path price.");
        btn.disabled = false;
      }
    });
  });

  table?.querySelectorAll("[data-price-clear]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const slug = btn.getAttribute("data-price-clear");
      if (!slug || !window.confirm(`Remove the whole-path price for ${slug}?`)) return;
      btn.disabled = true;
      try {
        await api.adminDeletePricing(slug, adminState.session);
        await refreshPricing();
      } catch (err) {
        if (isAuthError(err)) return lockOut();
        showPricingError(err instanceof Error ? err.message : "Could not remove the path price.");
        btn.disabled = false;
      }
    });
  });
}

async function refreshAdminTable() {
  try {
    const result = await listDrops({ limit: 100 });
    adminState.drops = result.drops ?? [];
  } catch {
    adminState.drops = [];
  }
  const table = document.getElementById("adminTable");
  if (table) table.innerHTML = rowsHtml(adminState.drops);
}

async function refreshPricing() {
  try {
    const result = await api.adminListPricing(adminState.session);
    adminState.pricing = result.pricing ?? [];
  } catch (err) {
    if (isAuthError(err)) return lockOut();
    adminState.pricing = [];
  }
  const table = document.getElementById("adminPricingTable");
  if (table) table.innerHTML = pricingRowsHtml(adminState.pricing, roadmaps());
  bindPricing();
}

defineService({ id: "admin", render: renderAdmin });
