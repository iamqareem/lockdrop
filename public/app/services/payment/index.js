/**
 * Payment service — a single drop: the checkout page.
 *
 * The URL is never present in the page source. It is fetched from /api/unlock
 * only after the server has confirmed the TON payment (or the sponsored task).
 *
 * Owns its state in `./state.js`; the rest of the app only ever links to
 * `#/drop/<id>` and lets this service resolve what that means.
 */
import { getDrop } from "../../drops.js";
import { api } from "../../api.js";
import { getConfig } from "../../config.js";
import { renderShell } from "../../core/shell.js";
import { bus } from "../../core/bus.js";
import { defineService } from "../../core/service.js";
import { brandMark, icon } from "../../icons.js";
import { CATEGORY_BY_ID } from "../../categories.js";
import {
  escapeHtml,
  shortAddress,
  formatPrice,
  verdictClass,
  copyText,
} from "../../util.js";
import { sendTonPayment, TON_TOKENS } from "../../wallet.js";
import { hasMonetag, monetagLink } from "../../ads.js";
import { paymentState } from "./state.js";

function detailHtml(drop) {
  const isFree = drop.unlockMode === "free_ad" || drop.isAdminAd;
  const category = CATEGORY_BY_ID.get(drop.categoryId);
  const pass =
    !isFree && drop.roadmapSlug
      ? getConfig().roadmapPrices?.[drop.roadmapSlug] ?? null
      : null;

  return `
    <div class="narrow stack">
      <a href="#/" class="back-link" aria-label="Back to the feed">
        <span class="back-link-icon">${icon("back", "", 14)}</span>
        <span>Back to feed</span>
      </a>

      <div class="panel panel-lg stack">
        <div>
          <div class="row" style="align-items:flex-start;gap:12px">
            <span class="drop-brand">
              ${brandMark(drop.categoryId, "", 18)}
            </span>
            <div style="min-width:0;flex:1">
              <div class="tiny subtle" style="letter-spacing:.1em;text-transform:uppercase">
                ${escapeHtml(drop.category || category?.label || "Resource")}
              </div>
              <h1 class="panel-title" style="font-size:20px;margin-top:4px">
                ${escapeHtml(drop.title)}
              </h1>
            </div>
            <span class="${verdictClass(drop.verdict)}">
              <span class="verdict-dot"></span>${escapeHtml(drop.verdict)}
            </span>
            <button id="shareDropBtn" type="button" class="icon-btn" style="flex:none"
              aria-label="Copy link to this drop" title="Copy link to this drop">
              ${icon("share", "", 15)}
            </button>
          </div>

          ${
            drop.summary
              ? `<p class="muted" style="margin:12px 0 0;font-size:12.5px;line-height:1.6">${escapeHtml(
                  drop.summary
                )}</p>`
              : ""
          }
        </div>

        ${
          drop.isAdminAd
            ? `<div class="alert">
                 <strong>Platform sponsored</strong> — this drop is published by the
                 Fossgram team and is free to unlock.
               </div>`
            : ""
        }

        ${
          isFree
            ? ""
            : `
        <div>
          <div class="kv"><dt>Price</dt><dd>${escapeHtml(
            formatPrice(drop.price, drop.tokenSymbol)
          )}</dd></div>
          ${
            pass
              ? `<div class="kv"><dt>Whole path</dt><dd>${escapeHtml(
                  formatPrice(pass.price, pass.tokenSymbol)
                )}</dd></div>`
              : ""
          }
          <div class="kv"><dt>Seller</dt><dd>${escapeHtml(
            shortAddress(drop.sellerWallet)
          )}</dd></div>
          <div class="kv"><dt>Network</dt><dd>TON</dd></div>
        </div>`
        }

        <div id="unlockArea" class="stack-sm">
          ${
            isFree
              ? ""
              : `<button id="payBtn" type="button" class="btn btn-primary btn-block">
                   Pay ${escapeHtml(drop.price)} ${escapeHtml(drop.tokenSymbol)} &amp; unlock
                 </button>`
          }

          ${
            pass
              ? `<button id="pathPayBtn" type="button" class="btn btn-secondary btn-block">
                   Pay ${escapeHtml(pass.price)} ${escapeHtml(pass.tokenSymbol)} &amp; unlock whole path
                 </button>
                 <p class="tiny muted path-pass-note">
                   One payment covers every drop in this learning path.
                 </p>`
              : ""
          }

          ${
            // `free_ad` has no payment path, so this button is the *only*
            // way to unlock it. It must render for free drops too.
            isFree || drop.unlockMode === "paid_ad"
              ? `<button id="adBtn" type="button" class="btn ${
                  isFree ? "btn-primary" : "btn-secondary"
                } btn-block">
                   ${
                     isFree && !hasMonetag()
                       ? "Unlock the link"
                       : "Complete a sponsored task to unlock free"
                   }
                 </button>`
              : ""
          }

          <div id="adTimerBox" class="alert hidden" style="text-align:center">
            Sponsored task running… <span id="adCountdown" class="mono">0s</span>
          </div>

          <p id="payStatus" class="tiny muted hidden" style="text-align:center;margin:0"></p>

          ${
            isFree
              ? ""
              : `<div style="text-align:center">
                   <button id="toggleTxBtn" type="button" class="btn btn-ghost tiny">
                     Already paid? Verify a transaction hash
                   </button>
                 </div>
                 <form id="verifyTxForm" class="hidden btn-row" style="margin-top:8px">
                   <input id="txHashInput" type="text" required placeholder="0x… transaction hash"
                     class="input mono grow" />
                   <button type="submit" class="btn btn-primary">Verify</button>
                 </form>`
          }

          <div id="unlockError" class="alert alert-error hidden"></div>
        </div>

        <div id="unlockedBox" class="stack-sm hidden">
          <div class="alert alert-ok">Unlocked. This link is yours until the seller moves it.</div>
          <div class="urlbox">
            <input id="unlockedUrlInput" type="text" readonly class="input mono" />
            <button id="copyUnlockedBtn" type="button" class="btn btn-secondary">Copy</button>
          </div>
          <a id="unlockedAnchor" href="#" target="_blank" rel="noopener noreferrer"
            class="btn btn-primary btn-block">Open the link</a>
        </div>
      </div>

      <p class="tiny subtle" style="text-align:center;margin:0">
        The destination is encrypted at rest and released only after the server
        confirms payment on TON.
      </p>
    </div>`;
}

export function renderNotFound(message) {
  renderShell(
    "drop",
    `<div class="narrow panel stack" style="text-align:center">
       <h1 class="panel-title">Drop not found</h1>
       <p class="muted tiny">${escapeHtml(message)}</p>
       <a href="#/" class="btn btn-primary">Back to the feed</a>
     </div>`
  );
}

async function renderDropView(dropId) {
  renderShell("drop", `<div class="narrow"><div class="panel empty">Loading drop…</div></div>`);

  let drop;
  try {
    drop = await getDrop(dropId);
  } catch (err) {
    renderNotFound(err instanceof Error ? err.message : "This drop does not exist.");
    return;
  }
  // getDrop returns null for an unknown id rather than throwing. Without
  // this guard, detailHtml(null) throws and the global error handler blanks
  // the whole app — a bad link should only show a "not found" panel.
  if (!drop) {
    renderNotFound("This drop does not exist.");
    return;
  }

  paymentState.drop = drop;
  renderShell("drop", detailHtml(drop));

  const errorEl = document.getElementById("unlockError");
  const statusEl = document.getElementById("payStatus");
  const timerBox = document.getElementById("adTimerBox");
  const countEl = document.getElementById("adCountdown");

  document.getElementById("shareDropBtn")?.addEventListener("click", async () => {
    const btn = document.getElementById("shareDropBtn");
    const ok = await copyText(`${window.location.origin}/#/drop/${drop.id}`);
    btn.classList.toggle("is-copied", ok);
    btn.title = ok ? "Copied" : "Copy failed";
    setTimeout(() => {
      btn.classList.remove("is-copied");
      btn.title = "Copy link to this drop";
    }, 1400);
  });

  function showError(message) {
    errorEl.textContent = message;
    errorEl.classList.remove("hidden");
  }

  function clearError() {
    errorEl.classList.add("hidden");
  }

  function reveal(url) {
    document.getElementById("unlockArea").classList.add("hidden");
    document.getElementById("unlockedUrlInput").value = url;
    document.getElementById("unlockedAnchor").href = url;
    document.getElementById("unlockedBox").classList.remove("hidden");
    // The roadmap service advances the learner's path from this one event.
    bus.emit("drop:unlocked", drop);
  }

  async function releaseByTask(taskId) {
    const result = await api.unlock({ dropId: drop.id, taskId });
    reveal(result.url);
  }

  document.getElementById("toggleTxBtn")?.addEventListener("click", () => {
    document.getElementById("verifyTxForm")?.classList.toggle("hidden");
  });

  document.getElementById("copyUnlockedBtn")?.addEventListener("click", async () => {
    const btn = document.getElementById("copyUnlockedBtn");
    const ok = await copyText(document.getElementById("unlockedUrlInput").value);
    btn.textContent = ok ? "Copied" : "Failed";
    setTimeout(() => {
      btn.textContent = "Copy";
    }, 1400);
  });

  /* ------------------------------------------------------- sponsored task */

  document.getElementById("adBtn")?.addEventListener("click", async () => {
    clearError();
    const btn = document.getElementById("adBtn");
    btn.disabled = true;

    try {
      // The server owns the timer; the Direct Link is just the sponsored
      // step shown to the visitor.
      const task = await api.unlock({ dropId: drop.id, method: "ad" });
      statusEl.classList.remove("hidden");
      const link = monetagLink();
      if (link) window.open(link, "_blank", "noopener");
      statusEl.textContent = "Complete the sponsored task, then continue.";

      await waitFor(task.waitSeconds ?? 8);
      statusEl.classList.add("hidden");
      await releaseByTask(task.taskId);
    } catch (err) {
      showError(err instanceof Error ? err.message : "The sponsored task failed.");
      statusEl.classList.add("hidden");
      btn.disabled = false;
    }
  });

  function waitFor(seconds) {
    return new Promise((resolve) => {
      timerBox.classList.remove("hidden");
      let left = seconds;
      countEl.textContent = `${left}s`;
      const timer = setInterval(() => {
        left -= 1;
        countEl.textContent = `${left}s`;
        if (left <= 0) {
          clearInterval(timer);
          timerBox.classList.add("hidden");
          resolve();
        }
      }, 1000);
    });
  }

  /* -------------------------------------------------------------- payment */

  /* One payment flow, two subjects: this drop, or the whole learning path. */
  async function payAndUnlock({ buttonId, token, price, subject, scope }) {
    const btn = document.getElementById(buttonId);
    if (!btn) return;
    clearError();
    btn.disabled = true;
    statusEl.classList.remove("hidden");

    try {
      const symbol = String(token || "GRAM").toUpperCase();
      if (!TON_TOKENS[symbol]) {
        throw new Error("Only GRAM, USDT and USDC payments are accepted.");
      }
      const reference = await sendTonPayment({
        token: symbol,
        price,
        // The server matches this string against the on-chain memo.
        dropId: subject,
        onStatus: (message) => {
          statusEl.textContent = message;
        },
      });

      statusEl.textContent = "Verifying the TON payment…";
      // TonAPI indexes a few seconds after the wallet broadcasts. Poll with
      // backoff instead of failing on the first "not found".
      let unlocked = false;
      for (let attempt = 0; attempt < 8 && !unlocked; attempt += 1) {
        if (attempt > 0) {
          statusEl.textContent = `Waiting for TON confirmation… (${attempt + 1}/8)`;
        }
        try {
          const result = await api.unlock({
            dropId: drop.id,
            txHash: reference,
            scope,
          });
          reveal(result.url);
          unlocked = true;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          const retryable = /no matching|not found|pending|lookup|temporar|try again|rate|timeout/i.test(message);
          if (!retryable || attempt === 7) throw err;
          await new Promise((resolve) => setTimeout(resolve, 4000));
        }
      }
    } catch (err) {
      showError(err instanceof Error ? err.message : "The payment failed.");
      statusEl.classList.add("hidden");
    } finally {
      btn.disabled = false;
    }
  }

  document.getElementById("payBtn")?.addEventListener("click", () => {
    void payAndUnlock({
      buttonId: "payBtn",
      token: drop.tokenSymbol,
      price: drop.price,
      subject: drop.id,
      scope: "drop",
    });
  });

  document.getElementById("pathPayBtn")?.addEventListener("click", () => {
    if (!pass) return;
    void payAndUnlock({
      buttonId: "pathPayBtn",
      token: pass.tokenSymbol,
      price: pass.price,
      subject: `roadmap:${drop.roadmapSlug}`,
      scope: "roadmap",
    });
  });

  document.getElementById("verifyTxForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearError();
    statusEl.textContent = "Verifying the transaction…";
    statusEl.classList.remove("hidden");
    try {
      const txHash = document.getElementById("txHashInput").value.trim();
      const result = await api.unlock({ dropId: drop.id, txHash });
      reveal(result.url);
    } catch (err) {
      showError(err instanceof Error ? err.message : "Verification failed.");
      statusEl.classList.add("hidden");
    }
  });
}

defineService({ id: "drop", render: renderDropView });
