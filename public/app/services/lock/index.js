/**
 * The create wizard.
 *
 * Step 1  Name the resource and pick a category.
 * Step 2  Paste the link — it is verified server-side against that category
 *         and a full report is shown before the wizard advances.
 * Step 3  Choose the unlock mode, token and price, and set the payout wallet.
 *
 * The verification in step 2 is the gate: a Blocked verdict never reaches
 * step 3, and the server refuses to store a blocked link regardless.
 *
 * Owns its state in `./state.js`. Nothing outside reaches into it — the
 * shell's wallet connection lands here through the bus (`wallet:connected`),
 * which is the only cross-service channel this service listens on.
 */
import { api } from "../../api.js";
import { getConfig } from "../../config.js";
import { renderShell } from "../../core/shell.js";
import { bus } from "../../core/bus.js";
import { defineService } from "../../core/service.js";
import { brandMark, icon } from "../../icons.js";
import { CATEGORIES, CATEGORY_BY_ID, quickCheck } from "../../categories.js";
import { feeTierFor } from "../../shared/drop.js";
import { escapeHtml, debounce, copyText } from "../../util.js";
import { isTonAddress } from "../../wallet.js";
import { lockState } from "./state.js";

const TOKENS = [
  {
    symbol: "POL",
    address: "0x0000000000000000000000000000000000000000",
    decimals: 18,
  },
  {
    symbol: "USDT",
    address: "0xc2132d05d31c914a87c6611c10748aeb04b58e8f",
    decimals: 6,
  },
  {
    symbol: "USDC",
    address: "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359",
    decimals: 6,
  },
];

const UNLOCK_MODES = [
  {
    id: "paid_pure",
    label: "Paid",
    hint: "Pay to unlock — no ads.",
  },
  {
    id: "free_ad",
    label: "Free (8s ad)",
    hint: "Free to unlock after an ~8-second ad.",
  },
];

/**
 * The fee tier a mode is sold at, read from the shared contract mirror so the
 * browser never hard-codes the fee. `npm run check` keeps it in step with
 * the compiled contract.
 */
function modeTier(mode) {
  return feeTierFor(mode);
}

const STEP_LABELS = ["name", "link", "price"];

function stepperHtml(step) {
  return `
    <div class="steps">
      ${STEP_LABELS.map(
        (label, i) =>
          `<span class="${i + 1 === step ? "is-current" : ""}">${i + 1} ${label}</span>`
      ).join('<span aria-hidden="true">·</span>')}
    </div>`;
}

function categoryGridHtml() {
  return `
    <div class="category-grid">
      ${CATEGORIES.map(
        (cat) => `
        <button type="button" class="category-option ${
          lockState.categoryId === cat.id ? "is-active" : ""
        }" data-category="${cat.id}">
          ${brandMark(cat.id, "brand-mark", 16)}
          <span class="category-option-text">
            <span class="category-option-name">${escapeHtml(cat.label)}</span>
            <span class="category-option-hint">${escapeHtml(cat.hint)}</span>
          </span>
        </button>`
      ).join("")}
    </div>`;
}

function reportHtml(report) {
  if (!report) return "";
  const slug = report.verdict.toLowerCase();
  const findings = (report.findings ?? []).filter(
    (f) => f.severity !== "info"
  );

  const probe = report.probe;
  const probeLines = [];
  if (probe) {
    if (probe.status) probeLines.push(`HTTP ${probe.status}`);
    if (probe.contentType) probeLines.push(probe.contentType);
    if (probe.redirectChain?.length > 1) {
      probeLines.push(`${probe.redirectChain.length - 1} redirect(s)`);
    }
    if (probe.title) probeLines.push(probe.title);
    if (probe.error) probeLines.push(probe.error);
  }

  return `
    <div class="report">
      <div class="row" style="align-items:flex-start">
        <div style="min-width:0">
          <span class="verdict verdict-${escapeHtml(report.verdict)}">
            <span class="verdict-dot"></span>${escapeHtml(report.verdict)}
          </span>
          <p class="muted" style="margin:8px 0 0;font-size:12px;line-height:1.55">
            ${escapeHtml(report.reason)}
          </p>
        </div>
        <div style="text-align:right;flex-shrink:0">
          <div class="mono tiny subtle">risk ${report.score ?? 0}/100</div>
          <div class="tiny subtle" style="margin-top:2px">
            ${report.source === "cached"
              ? "cached verdict"
              : report.source === "ai"
                ? "AI judged"
                : "local checks"}
          </div>
        </div>
      </div>

      ${
        probeLines.length
          ? `<div class="tiny subtle" style="margin-top:10px;font-family:var(--font-mono)">
               ${escapeHtml(probeLines.join(" · "))}
             </div>`
          : ""
      }

      ${
        findings.length
          ? `<div style="margin-top:12px">
               ${findings
                 .map(
                   (f) => `
                 <div class="finding sev-${escapeHtml(f.severity)}">
                   <span class="finding-dot"></span>
                   <span>
                     ${escapeHtml(f.message)}
                     ${
                       f.detail
                         ? `<span class="subtle tiny" style="display:block;margin-top:2px">${escapeHtml(
                             f.detail
                           )}</span>`
                         : ""
                     }
                   </span>
                 </div>`
                 )
                 .join("")}
             </div>`
          : `<div class="tiny subtle" style="margin-top:10px">No issues found.</div>`
      }

      <div class="card-score is-${escapeHtml(slug)}" style="margin-top:12px">
        <span style="width:${Math.max(4, Math.min(100, report.score ?? 0))}%"></span>
      </div>
    </div>`;
}

/**
 * Step one is a prompt, not a form. The name is the only thing asked for,
 * and the category modal opens as soon as the name makes sense.
 */
function stepOneHtml() {
  return `
    <div class="prompt">
      <p class="prompt-ask">What are you sharing?</p>
      <div class="prompt-row">
        <input id="wizardTitle" type="text" maxlength="120" class="prompt-field"
          placeholder="Name what you are sharing" autocomplete="off"
          value="${escapeHtml(lockState.title)}" />
        <button id="nameGoBtn" type="button" class="prompt-go" aria-label="Continue">
          ${icon("arrowRight", "", 14)}
        </button>
      </div>
      <p class="prompt-hint">
        press <kbd>enter</kbd> or tap the arrow to choose a category
      </p>
    </div>
    <div id="step1Error" class="alert alert-error hidden" style="margin-top:16px"></div>`;
}

/**
 * The category modal. Picking a mark is the confirmation — there is no second
 * button to press.
 */
function categoryModalHtml() {
  if (!lockState.categoryModalOpen) return "";
  return `
    <div class="modal-backdrop" id="categoryModalBackdrop">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="categoryModalTitle">
        <div class="modal-head">
          <div>
            <h2 class="modal-title" id="categoryModalTitle">What kind of resource is this?</h2>
            <p class="modal-subtitle">Pick the service it lives on, so the link can be checked against it.</p>
          </div>
          <button id="closeCategoryModal" type="button" class="icon-btn" aria-label="Close">
            ${icon("close", "", 14)}
          </button>
        </div>
        ${categoryGridHtml()}
      </div>
    </div>`;
}

function stepTwoHtml() {
  const category = CATEGORY_BY_ID.get(lockState.categoryId);
  return `
    <div class="prompt">
      <p class="prompt-ask">Where does it live?</p>
      <input id="wizardUrl" type="url" inputmode="url" spellcheck="false"
        class="prompt-field is-mono"
        placeholder="${escapeHtml(category?.hint ?? "https://…")}"
        value="${escapeHtml(lockState.url)}" />
      <p class="prompt-hint" id="urlHint"></p>
    </div>

    <div class="field" style="margin-top:14px">
      <label for="wizardSummary" class="prompt-ask">Summary</label>
      <input id="wizardSummary" type="text" class="prompt-field is-mono"
        placeholder="Short summary (20–250 chars)"
        maxlength="250"
        value="${escapeHtml(lockState.summary ?? "")}" />
    </div>

    <div id="summaryError" class="alert alert-error hidden" style="margin-top:6px"></div>

    <div class="prompt-meta">
      <button id="prevStep2Btn" type="button" class="btn btn-ghost">
        ${icon("back", "", 13)} Back
      </button>
      <button id="nextStep2Btn" type="button" class="btn btn-primary" disabled>
        Continue
      </button>
    </div>

    <div id="step2Error" class="alert alert-error hidden" style="margin-top:16px"></div>
    <div id="reportBox" style="margin-top:16px">${reportHtml(lockState.report)}</div>`;
}

function stepThreeHtml() {
  const mode = UNLOCK_MODES.find((m) => m.id === lockState.unlockMode) ?? UNLOCK_MODES[0];
  const token = TOKENS.find((t) => t.address === lockState.tokenAddress) ?? TOKENS[0];
  const isFree = lockState.unlockMode === "free_ad";
  const fee = modeTier(lockState.unlockMode);
  const feeBps = fee?.bps ?? 0;
  const feePercent = feeBps / 100;
  const price = Number(lockState.price) || 0;
  const net = price * (1 - feeBps / 10000);

  return `
    <div class="prompt">
      <p class="prompt-ask">What is it worth?</p>
      <div class="prompt-row">
        <input id="step3Price" type="text" inputmode="decimal" class="prompt-field is-mono"
          placeholder="0.00" value="${escapeHtml(lockState.price)}" />
        <span class="prompt-unit">${escapeHtml(token.symbol)}</span>
        <button id="lockBtn" type="button" class="prompt-go" aria-label="Lock the link">
          ${icon("arrowRight", "", 14)}
        </button>
      </div>
      <p class="prompt-hint">
        ${
          isFree
            ? "free to unlock — a sponsored task opens it"
            : `platform fee ${feePercent}% — you keep ${net.toFixed(4)} ${escapeHtml(
                token.symbol
              )}`
        }
      </p>
    </div>

    <div class="prompt-meta">
      <button id="prevStep3Btn" type="button" class="btn btn-ghost">
        ${icon("back", "", 13)} Back
      </button>
    </div>

    <div class="panel" style="margin-top:18px">
      <div class="prompt-meta" style="margin-bottom:16px">
        <span class="label-mono">${escapeHtml(lockState.title)}</span>
        <span class="verdict verdict-${escapeHtml(
          lockState.report?.verdict ?? "Checked"
        )}"><span class="verdict-dot"></span>${escapeHtml(
          lockState.report?.verdict ?? "Checked"
        )}</span>
      </div>

      <div class="stack">
        <div class="field">
          <span class="label-mono">Unlock mode</span>
          <div class="segmented">
            ${UNLOCK_MODES.map(
              (m) => `
              <button type="button" class="${
                lockState.unlockMode === m.id ? "is-active" : ""
              }" data-mode="${m.id}">${escapeHtml(m.label)}</button>`
            ).join("")}
          </div>
          <span class="hint">${escapeHtml(mode.hint)}</span>
        </div>

        ${
          isFree
            ? ""
            : `
        <div class="field">
          <span class="label-mono">Token</span>
          <div class="segmented">
            ${TOKENS.map(
              (t) => `
              <button type="button" class="${
                lockState.tokenAddress === t.address ? "is-active" : ""
              }" data-token="${t.address}">${t.symbol}</button>`
            ).join("")}
          </div>
        </div>

        <div class="field">
          <span class="label-mono">Your payout wallet</span>
          <input id="step3Seller" type="text" spellcheck="false" class="input mono"
            placeholder="UQ…" value="${escapeHtml(lockState.sellerWallet)}" />
          <span class="hint">Connect a wallet to fill it automatically.</span>
        </div>`
        }
      </div>
    </div>

    <div id="step3Error" class="alert alert-error hidden" style="margin-top:16px"></div>
  `;
}

function successHtml() {
  const drop = lockState.lastCreated;
  if (!drop) return "";
  const shareUrl = `${window.location.origin}/#/drop/${drop.id}`;
  return `
    <div class="panel" style="margin-top:18px">
      <div class="row" style="padding-bottom:12px;border-bottom:1px solid var(--border)">
        <span class="verdict verdict-Trusted"><span class="verdict-dot"></span>Locked</span>
        <span class="mono tiny subtle">${escapeHtml(drop.id)}</span>
      </div>
      <h3 class="panel-title" style="margin:14px 0 4px">${escapeHtml(drop.title)}</h3>
      <p class="mono tiny muted" style="margin:0">
        ${
          drop.unlockMode === "free_ad"
            ? "Free via sponsored task"
            : `${escapeHtml(drop.price)} ${escapeHtml(drop.tokenSymbol)} · Polygon PoS`
        }
      </p>
      <div class="urlbox" style="margin-top:16px">
        <input type="text" readonly class="input mono" value="${escapeHtml(shareUrl)}" />
        <button id="copyShareBtn" type="button" class="btn btn-secondary">Copy</button>
      </div>
      <a href="#/drop/${escapeHtml(drop.id)}" class="btn btn-primary btn-block" style="margin-top:10px">
        Open checkout link
      </a>
    </div>`;
}

function renderCreateView() {
  const steps = { 1: stepOneHtml, 2: stepTwoHtml, 3: stepThreeHtml };
  const html = steps[lockState.wizardStep]();

  // Step one is just a prompt — no card around it, and it sits in the
  // middle of the screen rather than at the top of it.
  const body =
    lockState.wizardStep === 1
      ? `<div class="narrow prompt-stage">${html}</div>`
      : `
    <div class="narrow">
      <div class="panel panel-lg">
        ${stepperHtml(lockState.wizardStep)}
        ${html}
      </div>
      ${successHtml()}
    </div>`;

  renderShell("create", `${body}${categoryModalHtml()}`);

  wireCreateView();
}

let categoryModalTimer = null;

/** Opens the category modal shortly after the name is filled in. */
function openCategoryModalSoon() {
  if (categoryModalTimer) clearTimeout(categoryModalTimer);
  categoryModalTimer = setTimeout(() => {
    if (lockState.wizardStep !== 1) return;
    if (lockState.title.trim().length < 3) return;
    if (lockState.categoryModalOpen) return;
    lockState.categoryModalOpen = true;
    renderCreateView();
  }, 800);
}

function showError(id, message) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = message;
  el.classList.remove("hidden");
}

function clearError(id) {
  document.getElementById(id)?.classList.add("hidden");
}

const SUMMARY_MIN = 20;
const SUMMARY_MAX = 250;
/*
 * The wizard's and the backend's rules for the summary are the same rule:
 * printable ASCII, then everything from Latin-1 upwards, which covers
 * accented letters, Cyrillic, CJK and the surrogate pairs emojis are made of.
 */
const SUMMARY_PATTERN = /^[\x20-\x7E\u00A1-\uFFFF]+$/;

/**
 * The summary's validation message, or null once it is acceptable.
 *
 * The field is compulsory, so an empty summary is a problem like any other.
 * Whether the message is actually painted on screen is left to the caller —
 * step two should not open already shouting at someone who has not typed yet.
 */
function summaryProblem() {
  const summary = lockState.summary.trim();
  if (summary.length < SUMMARY_MIN) {
    return `Summary must be at least ${SUMMARY_MIN} characters`;
  }
  if (summary.length > SUMMARY_MAX) {
    return `Summary must be at most ${SUMMARY_MAX} characters`;
  }
  if (!SUMMARY_PATTERN.test(summary)) {
    return "Summary must contain printable characters, emojis and spaces only";
  }
  return null;
}

function renderReport() {
  const box = document.getElementById("reportBox");
  if (box) box.innerHTML = reportHtml(lockState.report);

  const next = document.getElementById("nextStep2Btn");
  if (next) {
    const blocked = lockState.report?.verdict === "Blocked";
    // Continue needs both halves of step two: a link that passed, and a
    // summary that holds up. This is the only place the button's state is
    // decided, so the two conditions can never drift apart.
    next.disabled = !lockState.report || blocked || summaryProblem() !== null;
    next.textContent = blocked ? "Blocked" : "Continue";
  }
}

async function runVerification() {
  const url = lockState.url.trim();
  const categoryId = lockState.categoryId;

  const local = quickCheck(categoryId, url);
  const hint = document.getElementById("urlHint");
  if (hint) {
    hint.textContent = local.message;
    hint.style.color = local.ok ? "var(--ok)" : "var(--warn)";
  }
  if (!local.ok) {
    clearError("step2Error");
    return;
  }

  lockState.verifying = true;
  const nextBtn = document.getElementById("nextStep2Btn");
  if (nextBtn) {
    nextBtn.disabled = true;
    nextBtn.textContent = "Checking…";
  }

  try {
    const result = await api.verify({ url, categoryId, title: lockState.title });
    lockState.report = result.report;
    clearError("step2Error");
  } catch (err) {
    lockState.report = null;
    showError(
      "step2Error",
      err instanceof Error ? err.message : "Verification failed. Try again."
    );
  } finally {
    lockState.verifying = false;
    renderReport();
  }
}

const debouncedVerify = debounce(() => {
  if (lockState.wizardStep === 2) void runVerification();
}, 450);

function wireCreateView() {
  const titleInput = document.getElementById("wizardTitle");

  if (titleInput) {
    titleInput.addEventListener("input", (e) => {
      lockState.title = e.target.value;
      clearError("step1Error");
      // The category modal opens once the name makes sense — on Enter, or
      // once they stop typing.
      if (lockState.title.trim().length >= 3) {
        if (!lockState.categoryModalOpen) openCategoryModalSoon();
      } else {
        lockState.categoryModalOpen = false;
      }
    });

    titleInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (lockState.title.trim().length < 3) {
          showError("step1Error", "Give the resource a name of at least 3 characters.");
          return;
        }
        clearError("step1Error");
        lockState.categoryModalOpen = true;
        renderCreateView();
        document.querySelector(".category-option")?.focus();
      }
      if (e.key === "Escape" && lockState.categoryModalOpen) {
        lockState.categoryModalOpen = false;
        renderCreateView();
        titleInput.focus();
      }
    });
  }

  document.querySelectorAll("[data-category]").forEach((btn) => {
    btn.addEventListener("click", () => {
      lockState.categoryId = btn.getAttribute("data-category") || "";
      lockState.report = null;
      lockState.categoryModalOpen = false;
      lockState.wizardStep = 2;
      renderCreateView();
    });
  });

  document.getElementById("nameGoBtn")?.addEventListener("click", () => {
    if (lockState.title.trim().length < 3) {
      showError("step1Error", "Give the resource a name of at least 3 characters.");
      return;
    }
    clearError("step1Error");
    lockState.categoryModalOpen = true;
    renderCreateView();
    document.querySelector(".category-option")?.focus();
  });

  document.getElementById("closeCategoryModal")?.addEventListener("click", () => {
    lockState.categoryModalOpen = false;
    renderCreateView();
    document.getElementById("wizardTitle")?.focus();
  });

  document.getElementById("categoryModalBackdrop")?.addEventListener("click", (e) => {
    if (e.target.id !== "categoryModalBackdrop") return;
    lockState.categoryModalOpen = false;
    renderCreateView();
  });

  document.getElementById("prevStep2Btn")?.addEventListener("click", () => {
    lockState.wizardStep = 1;
    renderCreateView();
  });

  const urlInput = document.getElementById("wizardUrl");
  if (urlInput) {
    urlInput.addEventListener("input", (e) => {
      lockState.url = e.target.value;
      lockState.report = null;
      renderReport();
      debouncedVerify();
    });
    urlInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        void runVerification();
      }
    });
  }

  document.getElementById("wizardSummary")?.addEventListener("input", (e) => {
    lockState.summary = e.target.value;
    const problem = summaryProblem();
    // Stay quiet until there is something to complain about, so an untouched
    // field does not greet anyone with a red box.
    if (problem && lockState.summary.trim()) showError("summaryError", problem);
    else clearError("summaryError");
    renderReport();
  });

  document.getElementById("nextStep2Btn")?.addEventListener("click", () => {
    if (!lockState.report) {
      showError("step2Error", "Verify the link before continuing.");
      return;
    }
    if (lockState.report.verdict === "Blocked") {
      showError("step2Error", "This link was blocked and cannot be locked.");
      return;
    }
    // The button is already disabled without a usable summary, so this is
    // the net for anyone who gets here another way (keyboard, restored state).
    const problem = summaryProblem();
    if (problem) {
      showError("summaryError", problem);
      return;
    }
    clearError("summaryError");
    clearError("step2Error");
    lockState.wizardStep = 3;
    renderCreateView();
  });

  document.getElementById("prevStep3Btn")?.addEventListener("click", () => {
    lockState.wizardStep = 2;
    renderCreateView();
  });

  document.querySelectorAll("[data-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      lockState.unlockMode = btn.getAttribute("data-mode") || "paid_pure";
      renderCreateView();
    });
  });

  document.querySelectorAll("[data-token]").forEach((btn) => {
    btn.addEventListener("click", () => {
      lockState.tokenAddress = btn.getAttribute("data-token") || TOKENS[0].address;
      const token = TOKENS.find((t) => t.address === lockState.tokenAddress);
      if (token) lockState.tokenSymbol = token.symbol;
      renderCreateView();
    });
  });

  document.getElementById("step3Price")?.addEventListener("input", (e) => {
    lockState.price = e.target.value;
  });

  document.getElementById("step3Seller")?.addEventListener("input", (e) => {
    lockState.sellerWallet = e.target.value;
  });

  document.getElementById("lockBtn")?.addEventListener("click", async () => {
    const isFree = lockState.unlockMode === "free_ad";
    clearError("step3Error");

    if (!isFree) {
      if (!isTonAddress(lockState.sellerWallet)) {
        showError("step3Error", "Enter a valid TON payout wallet address (UQ…).");
        return;
      }
      if (!Number.isFinite(Number(lockState.price)) || Number(lockState.price) <= 0) {
        showError("step3Error", "Price must be greater than zero.");
        return;
      }
    }

    const btn = document.getElementById("lockBtn");
    lockState.creating = true;
    btn.disabled = true;
    btn.classList.add("is-busy");
    btn.setAttribute("aria-busy", "true");

    const token = TOKENS.find((t) => t.address === lockState.tokenAddress) ?? TOKENS[0];

    try {
      const result = await api.createDrop({
        title: lockState.title.trim(),
        categoryId: lockState.categoryId,
        url: lockState.url.trim(),
        summary: lockState.summary.trim(),
        sellerWallet: lockState.sellerWallet.trim(),
        tokenAddress: token.address,
        tokenSymbol: token.symbol,
        tokenDecimals: token.decimals,
        price: lockState.price,
        unlockMode: lockState.unlockMode,
      });

      lockState.lastCreated = result.drop;
      lockState.title = "";
      lockState.url = "";
      lockState.summary = "";
      lockState.report = null;
      lockState.wizardStep = 1;
      lockState.creating = false;
      renderCreateView();
    } catch (err) {
      lockState.creating = false;
      btn.disabled = false;
      btn.classList.remove("is-busy");
      btn.removeAttribute("aria-busy");
      const message = err instanceof Error ? err.message : "Could not lock the link.";
      showError("step3Error", message);
      if (err?.payload?.report) {
        lockState.report = err.payload.report;
        renderCreateView();
      }
    }
  });

  document.getElementById("copyShareBtn")?.addEventListener("click", async () => {
    if (!lockState.lastCreated) return;
    const btn = document.getElementById("copyShareBtn");
    const ok = await copyText(`${window.location.origin}/#/drop/${lockState.lastCreated.id}`);
    btn.textContent = ok ? "Copied" : "Failed";
    setTimeout(() => {
      btn.textContent = "Copy";
    }, 1400);
  });
}

// A connected wallet is the natural payout address. The shell owns the
// wallet session; this service only hears about it over the bus. Subscribe at
// module load so a restored session before visiting #/lock is not missed.
bus.on("wallet:connected", (address) => {
  if (!lockState.sellerWallet && address) {
    lockState.sellerWallet = address;
  }
});

function unmount() {
  if (categoryModalTimer) {
    clearTimeout(categoryModalTimer);
    categoryModalTimer = null;
  }
}

defineService({ id: "lock", render: renderCreateView, unmount });
