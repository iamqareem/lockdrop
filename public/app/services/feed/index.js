/**
 * The drop feed.
 *
 * The page is deliberately quiet: a toolbar, a masonry of cards, and one
 * vivid search composer docked along the bottom. The composer is the hero —
 * it is the only thing on the page that moves, and it is always in reach.
 *
 * Typing queries Turso straight from the browser and repaints the feed in
 * place. Only the list is re-rendered, never the whole shell, so the input
 * keeps its focus and the caret keeps its position while the user types.
 *
 * This service owns the drop list, the category picker and the count; the
 * search service (`./search`) owns the query and the composer. Feed imports
 * search — never the other way around.
 */
import { listDrops, countByCategory } from "../../drops.js";
import { state } from "../../state.js";
import { defineService } from "../../core/service.js";
import { renderShell } from "../../core/shell.js";
import { brandMark, icon } from "../../icons.js";
import { CATEGORIES } from "../../categories.js";
import {
  escapeHtml,
  shortAddress,
  timeAgo,
  formatPrice,
  verdictClass,
  verdictSlug,
  copyText,
} from "../../util.js";
import { bus } from "../../core/bus.js";
import { parseHash, render } from "../../core/router.js";
import {
  composerHtml,
  setListSize,
  runSearch,
  bind,
  paintComposers,
  mountTopSearch,
  focusComposer,
} from "../search/index.js";
import { searchState } from "../search/state.js";
import {
  loadManifest,
  roadmaps,
  activeRoadmap,
  selectRoadmap,
  setEnabled,
  joinSteps,
  pathRailHtml,
  stepBadgeHtml,
} from "../roadmap/index.js";
import { feedState } from "./state.js";
import { partitionByKind } from "./content-kind.js";

/** Guards against a slow response landing on top of a newer one. */
let requestId = 0;

/** The query currently in flight, so the next one can cancel it. */
let inFlight = null;

/** The bottom composer's binding, removed on unmount. */
let unbindSearch = null;

/** The top composer's binding, removed on unmount. */
let unbindTopSearch = null;

/** The document-level Escape handler, re-bound on every render. */
let escapeHandler = null;

// The search service owns the inputs; it emits these instead of calling the
// feed directly. Listen once at module load so both composers drive the same
// query no matter which one is visible at this breakpoint.
bus.on("search:changed", () => {
  if (parseHash().view === "feed") void loadFeed();
});
bus.on("search:paint", () => {
  if (parseHash().view === "feed") paintComposer();
});
bus.on("roadmap:changed", () => {
  if (parseHash().view === "feed") render();
});
// The Paths view hands a slug back here; activate it and land on the feed's
// existing path rail. The one-shot flag keeps the next render in path mode.
bus.on("paths:open", (slug) => {
  if (!slug) return;
  const onFeed = parseHash().view === "feed";
  // Set the hand-off BEFORE selectRoadmap: it emits roadmap:changed, which
  // renders the feed synchronously when we are already there. Doing it the
  // other way round lets that render and this one race, and the later one
  // would drop the visitor back into the chronological feed.
  feedState.mode = "path";
  feedState.pathHandoff = true;
  document.body.dataset.pathMode = "1";
  selectRoadmap(slug);
  if (!onFeed) location.hash = "#/";
});

// The logo and every Drops control are an explicit way out of a path. This
// also covers a click on Drops while the hash is already #/, where no
// hashchange would otherwise fire to repaint the feed.
bus.on("feed:home", () => {
  feedState.mode = "feed";
  feedState.pathHandoff = false;
  document.body.dataset.pathMode = "0";
  if (parseHash().view === "feed") render();
});

/** Free for sponsored drops, otherwise the priced token amount. */
function priceLabel(drop) {
  return drop.unlockMode === "free_ad" || drop.isAdminAd
    ? "Free"
    : formatPrice(drop.price, drop.tokenSymbol);
}

function cardHtml(drop) {
  const score = Math.max(0, Math.min(100, drop.verdictScore ?? 0));
  const slug = verdictSlug(drop.verdict);
  const price = priceLabel(drop);

  return `
    <div class="card">
      <a class="card-hit" href="#/drop/${escapeHtml(drop.id)}"
        aria-label="${escapeHtml(drop.title)}"></a>
      <div class="card-head">
        <span class="card-brand">${brandMark(drop.categoryId, "card-brand", 14)}</span>
        <span class="card-category">${escapeHtml(drop.category || drop.categoryId)}</span>
        ${stepBadgeHtml(drop)}
        <span class="${verdictClass(drop.verdict)} card-verdict">
          <span class="verdict-dot"></span>${escapeHtml(drop.verdict || "Checked")}
        </span>
      </div>
      <h3 class="card-title">${escapeHtml(drop.title)}</h3>
      <p class="card-summary">${escapeHtml(drop.summary || drop.verdictReason || "")}</p>
      ${
        score > 0
          ? `<div class="card-score is-${slug}"><span style="width:${Math.max(
              4,
              score
            )}%"></span></div>`
          : ""
      }
      <div class="card-foot">
        <span class="card-price">${escapeHtml(price)}${
          drop.isAdminAd ? `<span class="card-badge">Sponsored</span>` : ""
        }</span>
        <span class="card-foot-right">
          <span>${escapeHtml(timeAgo(drop.createdAt))}</span>
          <button type="button" class="card-share" data-share-id="${escapeHtml(
            drop.id
          )}" aria-label="Copy link to ${escapeHtml(drop.title)}"
            title="Copy link to this drop">
            ${icon("share", "", 12)}<span>Share</span>
          </button>
        </span>
      </div>
    </div>`;
}

/**
 * The landing band. CSS-only: hairlines and a faint grid do the work, so it
 * inherits both themes from the design tokens and needs no dependency.
 */
function heroHtml() {
  const hasPaths = roadmaps().length > 0;
  return `
    <section class="feed-hero" aria-labelledby="heroTitle">
      <div class="hero-grid" aria-hidden="true"></div>
      <p class="hero-eyebrow"><span class="hero-eyebrow-dot" aria-hidden="true"></span>Open-source roadmaps · shared cloud drops</p>
      <h1 class="hero-title" id="heroTitle">Open source, mapped and shared.</h1>
      <p class="hero-copy">
        Follow guided development roadmaps, then discover verified FOSS files
        and cloud storage links shared by the community — no gatekeeper,
        no guesswork.
      </p>
      <div class="hero-actions">
        ${
          hasPaths
            ? `<a href="#/paths" class="btn btn-primary">Explore a path</a>`
            : ""
        }
      </div>
    </section>`;
}

/** Desktop-only category strip; below 768px the menu tab owns this. */
function categoryRailHtml() {
  const counts = feedState.categoryCounts ?? {};
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
  const chip = (id, label) => {
    const active = feedState.feedCategory === id;
    const count = id ? (counts[id] ?? 0) : total;
    return `<button type="button" class="category-chip${active ? " is-active" : ""}"
      data-feed-category="${escapeHtml(id)}" aria-pressed="${active}">
      <span class="category-chip-icon">${brandMark(id || "all", "brand-mark", 15)}</span>
      <span>${escapeHtml(label)}</span>
      <span class="chip-count">${count}</span>
    </button>`;
  };
  return `
    <nav class="category-rail" aria-label="Filter drops by category">
      ${chip("", "Everything")}
      ${CATEGORIES.map((cat) => chip(cat.id, cat.label)).join("")}
    </nav>`;
}

/** A quiet contact band; the destination is owned by the CTA link itself. */
function ctaHtml() {
  return `
    <section class="feed-cta" aria-label="Contact">
      <div>
        <p class="feed-cta-copy">Building a learning path, or have something worth sharing?</p>
        <p class="feed-cta-sub">Talk to us on Telegram.</p>
      </div>
      <a class="btn btn-secondary" href="https://t.me/iamqareem"
        target="_blank" rel="noopener noreferrer">
        Contact ${brandMark("telegram", "cta-telegram", 14)}
      </a>
    </section>`;
}

/**
 * The toolbar. One control for browsing, one for adding — and nothing else.
 *
 * The theme and the wallet live in the top nav panel from tablet upwards,
 * and in the bottom bar on a phone. Either way they are never here.
 */
function toolbarHtml() {
  const active = CATEGORIES.find((c) => c.id === feedState.feedCategory);
  return `
    <div class="feed-toolbar">
      <button type="button" class="feed-tool category-btn${active ? " is-active" : ""}"
        id="categoryBtn" aria-haspopup="dialog"
        aria-label="${active ? `Category: ${escapeHtml(active.label)}` : "Choose a category"}"
        aria-expanded="${feedState.feedCategoryModalOpen}">
        ${icon("menu", "", 16)}
      </button>
      <button type="button" class="feed-tool theme-tool" data-theme-toggle
        aria-label="Toggle theme">
        ${state.isDarkMode ? icon("sun", "", 16) : icon("moon", "", 16)}
      </button>
    </div>`;
}

/**
 * The category picker.
 *
 * A modal rather than a strip of links: one control in the toolbar, and the
 * categories appear only when they are asked for.
 */
function categoryModalHtml() {
  if (!feedState.feedCategoryModalOpen) return "";
  const counts = feedState.categoryCounts ?? {};
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0);

  const option = (id, label) => {
    const active = feedState.feedCategory === id;
    const count = id ? (counts[id] ?? 0) : total;
    return `
      <button type="button" class="category-option${active ? " is-active" : ""}"
        data-feed-category="${escapeHtml(id)}" aria-pressed="${active}"
        aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">
        <span class="category-option-icon">
          ${brandMark(id || "all", "brand-mark", 22)}
        </span>
        <span class="category-count" data-count-for="${escapeHtml(id)}">${count}</span>
        ${active ? `<span class="category-check" aria-hidden="true">${icon("check", "", 12)}</span>` : ""}
      </button>`;
  };

  return `
    <div class="modal-backdrop modal-backdrop--sheet" id="feedCategoryBackdrop">
      <div class="modal modal--sheet modal--compact" role="dialog" aria-modal="true" aria-labelledby="feedCategoryTitle">
        <div class="sheet-handle" aria-hidden="true"></div>
        <div class="modal-head">
          <h2 class="modal-title" id="feedCategoryTitle">Category</h2>
          <button id="closeFeedCategory" type="button" class="icon-btn" aria-label="Close">
            ${icon("close", "", 14)}
          </button>
        </div>
        <div class="category-list">
          ${option("", "Everything")}
          ${CATEGORIES.map((cat) => option(cat.id, cat.label)).join("")}
        </div>
      </div>
    </div>`;
}

/**
 * The list itself.
 *
 * Only this is repainted while the user types, which is why the composer
 * keeps its focus.
 */
function skeletonsHtml() {
  return `<div class="feed">${Array.from({ length: 6 })
    .map(() => `<div class="skeleton" style="height:170px;margin-bottom:16px"></div>`)
    .join("")}</div>`;
}

/* ------------------------------------------------------------- stop points */

/** The two places a stop can land: after card 8 and after card 24. */
const STOP_AFTER = [8, 24];

/** One horizontal, snap-scrolling section between two grids of drops. */
function stopHtml({ id, kicker, title, action = "", cards }) {
  return `
    <section class="feed-stop" id="${id}" aria-labelledby="${id}-title">
      <header class="feed-stop-head">
        <div>
          <p class="feed-stop-kicker mono">${escapeHtml(kicker)}</p>
          <h2 class="feed-stop-title" id="${id}-title">${escapeHtml(title)}</h2>
        </div>
        ${action}
      </header>
      <div class="feed-rail">${cards}</div>
    </section>`;
}

/** Learning material: the static path catalog, as a swipeable rail. */
function learningStopHtml() {
  const paths = roadmaps();
  if (!paths.length) return "";
  const cards = paths
    .map((r) => {
      const steps = r.steps?.length ?? 0;
      return `
        <div class="rail-item">
          <button type="button" class="paths-card" data-open-path="${escapeHtml(r.slug)}">
            <span class="paths-card-top">
              <span class="paths-card-icon">${icon("paths", "", 16)}</span>
              <span class="paths-card-count mono">${steps} ${steps === 1 ? "step" : "steps"}</span>
            </span>
            <span class="paths-card-title">${escapeHtml(r.title)}</span>
            <span class="paths-card-summary">${escapeHtml(r.summary || "")}</span>
            <span class="paths-card-action">Open path ${icon("arrowRight", "", 13)}</span>
          </button>
        </div>`;
    })
    .join("");
  return stopHtml({
    id: "feedStopLearning",
    kicker: "Learning material",
    title: "Keep learning",
    action: `<button type="button" class="feed-stop-link" data-open-paths>All paths ${icon("arrowRight", "", 12)}</button>`,
    cards,
  });
}

/** Standalone files and links. Hidden entirely when there are none. */
function resourceStopHtml(standalone) {
  if (!standalone.length) return "";
  const cards = standalone
    .map(
      (drop) => `
        <div class="rail-item">
          <button type="button" class="paths-card" data-open-drop="${escapeHtml(drop.id)}">
            <span class="paths-card-top">
              <span class="paths-card-icon">${brandMark(drop.categoryId, "brand-mark", 16)}</span>
              <span class="paths-card-count mono">${escapeHtml(priceLabel(drop))}</span>
            </span>
            <span class="paths-card-title">${escapeHtml(drop.title)}</span>
            <span class="paths-card-summary">${escapeHtml(drop.summary || "")}</span>
            <span class="paths-card-action">View drop ${icon("arrowRight", "", 13)}</span>
          </button>
        </div>`
    )
    .join("");
  return stopHtml({
    id: "feedStopFiles",
    kicker: "Files & links",
    title: "Standalone drops",
    cards,
  });
}

/** Chunks the grid around the stops; every chunk is its own grid. */
function gridWithStopsHtml(drops, learning, resources) {
  const blocks = [];
  let chunk = [];
  const flush = () => {
    if (!chunk.length) return;
    blocks.push(`<div class="feed">${chunk.join("")}</div>`);
    chunk = [];
  };
  drops.forEach((drop, i) => {
    chunk.push(cardHtml(drop));
    if (i === STOP_AFTER[0] - 1 && learning) {
      flush();
      blocks.push(learning);
    }
    if (i === STOP_AFTER[1] - 1 && resources) {
      flush();
      blocks.push(resources);
    }
  });
  flush();
  return blocks.join("");
}

function listHtml() {
  if (feedState.mode === "path") {
    const roadmap = activeRoadmap();
    if (!roadmap) return `<div class="panel empty">No learning paths available yet.</div>`;
    const steps = joinSteps(roadmap, feedState.drops).filter((s) => s.drop);
    const rail = pathRailHtml(roadmap, steps);
    if (feedState.feedLoading && !feedState.feedLoaded) return rail + skeletonsHtml();
    if (!steps.length) {
      return `${rail}<div class="panel empty">No pieces of this path have been published yet.</div>`;
    }
    return `${rail}<div class="feed path-feed">${steps
      .map(
        (s) => `<div class="path-step${s.done ? " is-done" : ""}">
          <span class="path-step-no mono">${s.n}</span>${cardHtml(s.drop)}
        </div>`
      )
      .join("")}</div>`;
  }

  if (feedState.feedLoading && !feedState.feedLoaded) {
    return skeletonsHtml();
  }

  if (feedState.drops.length === 0) {
    const category = CATEGORIES.find((c) => c.id === feedState.feedCategory);
    const where = category ? ` in ${category.label}` : "";
    let message;
    if (searchState.searchQuery) {
      message = `Nothing matches “${escapeHtml(searchState.searchQuery)}”${where}.`;
    } else if (category) {
      message = `Nothing in ${escapeHtml(category.label)} yet.`;
    } else {
      message = "Nothing published yet.";
    }
    return `<div class="panel empty">${message}</div>`;
  }

  // Stops belong to the unfiltered chronological feed. Search, a category
  // filter and path mode each have their own shape and stay uninterrupted.
  const quiet =
    feedState.mode === "feed" &&
    !feedState.feedCategory &&
    !searchState.searchQuery.trim();
  const learning = quiet ? learningStopHtml() : "";
  const standalone = quiet ? partitionByKind(feedState.drops).resources : [];
  const resources = quiet ? resourceStopHtml(standalone) : "";
  const cards = gridWithStopsHtml(feedState.drops, learning, resources);
  if (!feedState.feedHasMore) return cards;
  return `${cards}
    <div class="feed-more">
      <button id="loadMoreBtn" type="button" class="btn btn-secondary">Load more</button>
    </div>`;
}

/* ------------------------------------------------------------------ paint */

function paintFeed() {
  const slot = document.getElementById("feedSlot");
  if (!slot) return;
  slot.innerHTML = listHtml();
  slot.classList.toggle(
    "is-busy",
    searchState.searchStatus === "searching" || feedState.feedBusy
  );
  document.getElementById("loadMoreBtn")?.addEventListener("click", loadMore);

  // The stop rails are painted with the list, so their controls are bound
  // here too. They only speak to the bus or the router, never to the feed.
  slot.querySelectorAll("[data-open-path]").forEach((btn) => {
    btn.addEventListener("click", () =>
      bus.emit("paths:open", btn.getAttribute("data-open-path"))
    );
  });
  slot.querySelectorAll("[data-open-drop]").forEach((btn) => {
    btn.addEventListener("click", () => {
      location.hash = `#/drop/${btn.getAttribute("data-open-drop")}`;
    });
  });
  slot.querySelectorAll("[data-open-paths]").forEach((btn) => {
    btn.addEventListener("click", () => {
      location.hash = "#/paths";
    });
  });
}

/**
 * Repaints the composer without touching the input.
 *
 * The text is only written back when it has drifted from the state, which
 * happens when the state changed from somewhere else — the clear button, the
 * Escape key. While the user is typing they are always the same, so the
 * caret never moves.
 */
function paintComposer() {
  paintComposers(feedState.drops.length, feedState.feedBusy);
  // The shell is rebuilt on every route change, so the composing flag has
  // to be carried across rather than remembered.
  setComposing(searchState.searchOpen);
}

function paintToolbar() {
  const activeId = feedState.feedCategory;
  const active = CATEGORIES.find((c) => c.id === activeId);
  const btn = document.getElementById("categoryBtn");
  if (btn) {
    btn.classList.toggle("is-active", Boolean(active));
    btn.setAttribute(
      "aria-label",
      active ? `Category: ${active.label}` : "Choose a category"
    );
  }
  document.querySelectorAll(".category-rail [data-feed-category]").forEach((chip) => {
    const on = (chip.getAttribute("data-feed-category") || "") === activeId;
    chip.classList.toggle("is-active", on);
    chip.setAttribute("aria-pressed", String(on));
  });
}

function paintModal() {
  const slot = document.getElementById("feedModalSlot");
  if (!slot) return;
  slot.innerHTML = categoryModalHtml();
  wireModal();
}

/* ------------------------------------------------------------------- load */

/**
 * Fetches the feed — or the search results — and paints them.
 *
 * A new call cancels the one in flight and takes the request number with
 * it, so a slow answer can never overwrite a newer one.
 */
async function loadFeed() {
  const id = ++requestId;
  if (inFlight) {
    inFlight.abort();
    inFlight = null;
  }
  const controller = new AbortController();
  inFlight = controller;

  const term = searchState.searchQuery;
  const searching = Boolean(term.trim());
  // A learning path spans every category and every drop of ONE roadmap —
  // not the newest 40 drops of the whole feed, which hides older paths.
  const isPath = feedState.mode === "path";
  const category = isPath ? "" : feedState.feedCategory;
  const roadmap = isPath ? activeRoadmap()?.slug ?? "" : "";
  feedState.feedBusy = true;
  // The skeleton is only for the very first paint. Afterwards the old cards
  // stay on screen, dimmed, until the new ones arrive.
  feedState.feedLoading = !feedState.feedLoaded && feedState.drops.length === 0;
  paintFeed();
  paintComposer();

  try {
    let drops;
    if (searching) {
      drops = await runSearch(term, {
        category,
        limit: 40,
        signal: controller.signal,
      });
    } else {
      const data = await listDrops({
        limit: 100,
        category,
        roadmap,
        signal: controller.signal,
      });
      drops = data.drops ?? [];
      feedState.feedCursor = data.nextCursor ?? null;
      feedState.feedHasMore = Boolean(data.hasMore);
      setListSize(drops.length);
    }

    if (id !== requestId) return;
    feedState.drops = drops;
    feedState.feedLoaded = true;
  } catch (err) {
    if (id !== requestId) return;
    if (err && err.name === "AbortError") return;
    feedState.drops = [];
    feedState.feedHasMore = false;
    setListSize(0);
    feedState.feedLoaded = true;
  } finally {
    if (id !== requestId) return;
    feedState.feedLoading = false;
    feedState.feedBusy = false;
    inFlight = null;
    paintFeed();
    paintComposer();
  }
}

async function loadMore() {
  const btn = document.getElementById("loadMoreBtn");
  if (!btn || btn.disabled) return;
  btn.disabled = true;
  btn.textContent = "Loading…";
  try {
    const data = await listDrops({
      limit: 40,
      category: feedState.feedCategory,
      cursor: feedState.feedCursor,
    });
    feedState.drops = feedState.drops.concat(data.drops ?? []);
    feedState.feedCursor = data.nextCursor ?? null;
    feedState.feedHasMore = Boolean(data.hasMore);
  } catch {
    /* the list stays as it is */
  }
  paintFeed();
  paintComposer();
}

/** Reads the category counts the first time the picker is opened. */
async function loadCategoryCounts() {
  if (feedState.categoryCounts) return;
  try {
    feedState.categoryCounts = await countByCategory();
    paintCounts();
  } catch {
    /* the counts are a nicety, not a requirement */
  }
}

function paintCounts() {
  const counts = feedState.categoryCounts;
  if (!counts) return;
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
  document.querySelectorAll("[data-count-for]").forEach((span) => {
    const id = span.getAttribute("data-count-for") || "";
    span.textContent = String(id ? counts[id] ?? 0 : total);
  });
}

/* ------------------------------------------------------------------ wire */

function closeCategoryModal() {
  feedState.feedCategoryModalOpen = false;
  paintModal();
  document.getElementById("categoryBtn")?.focus();
}

function chooseCategory(id) {
  feedState.feedCategory = id || "";
  feedState.feedCategoryModalOpen = false;
  paintModal();
  paintToolbar();
  void loadFeed();
}

function wireRail() {
  document.querySelectorAll(".category-rail [data-feed-category]").forEach((btn) => {
    btn.addEventListener("click", () => chooseCategory(btn.getAttribute("data-feed-category")));
  });
}

function wireModal() {
  document.getElementById("closeFeedCategory")?.addEventListener("click", closeCategoryModal);
  document.getElementById("feedCategoryBackdrop")?.addEventListener("click", (e) => {
    if (e.target.id !== "feedCategoryBackdrop") return;
    closeCategoryModal();
  });
  // Scoped to the sheet: paintModal() re-runs this, and the desktop rail must
  // never collect a second listener on every repaint.
  document.querySelectorAll("#feedModalSlot [data-feed-category]").forEach((btn) => {
    btn.addEventListener("click", () => chooseCategory(btn.getAttribute("data-feed-category")));
  });
}

/**
 * Marks the page as composing.
 *
 * On a phone the composer takes the whole bottom while it is open: the icon
 * bar and the theme toggle step out of the way, and the search is left
 * alone on the bottom edge.
 */
function setComposing(on) {
  document.querySelector(".shell")?.classList.toggle("is-composing", on);
}

function wireFeed() {
  // The search service binds the composer input and emits search:changed;
  // the feed only answers by reloading the list.

  wireRail();

  document.getElementById("categoryBtn")?.addEventListener("click", () => {
    feedState.feedCategoryModalOpen = true;
    paintModal();
    loadCategoryCounts();
    document.getElementById("closeFeedCategory")?.focus();
  });

  wireModal();

  // The feed repaints in place, so the share action is delegated from the
  // slot rather than rebound to every card.
  document.getElementById("feedSlot")?.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-share-id]");
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    const id = btn.getAttribute("data-share-id") || "";
    const ok = await copyText(`${window.location.origin}/#/drop/${id}`);
    const label = btn.querySelector("span");
    btn.classList.toggle("is-copied", ok);
    if (label) {
      const old = label.textContent;
      label.textContent = ok ? "Copied" : "Failed";
      setTimeout(() => {
        label.textContent = old;
        btn.classList.remove("is-copied");
      }, 1400);
    }
  });

  if (escapeHandler) document.removeEventListener("keydown", escapeHandler);
  escapeHandler = (e) => {
    if (e.key === "Escape" && feedState.feedCategoryModalOpen) {
      feedState.feedCategoryModalOpen = false;
      paintModal();
    }
  };
  document.addEventListener("keydown", escapeHandler);
}

/* ------------------------------------------------------------------ view */

function feedBodyHtml() {
  return `
    ${heroHtml()}
    ${toolbarHtml()}
    ${categoryRailHtml()}
    <div id="feedSlot" class="feed-slot">${listHtml()}</div>
    ${ctaHtml()}
    <div class="composer-dock">${composerHtml()}</div>
    <div id="feedModalSlot">${categoryModalHtml()}</div>`;
}

async function renderFeed() {
  await loadManifest();
  // Any ordinary arrival at the feed is the chronological feed. Only the
  // one-shot hand-off from Paths is allowed to keep the path rail open.
  if (!feedState.pathHandoff) feedState.mode = "feed";
  document.body.dataset.pathMode =
    feedState.mode === "path" && parseHash().view === "feed" ? "1" : "0";
  feedState.pathHandoff = false;
  renderShell("feed", feedBodyHtml());
  wireFeed();
  // One binding for the mobile dock, one for the desktop top-bar pill. Both
  // share the search service's query state and emit the same events.
  unbindSearch = bind(document.getElementById("feedSearch"), {
    onCompose: setComposing,
  });
  unbindTopSearch = mountTopSearch();

  // The search icon on another view asks for the search, so the composer
  // comes up focused once the feed is on screen.
  if (searchState.searchOpen) {
    searchState.searchOpen = false;
    focusComposer();
  }

  await loadFeed();
  /*
   * The counts are read afterwards, not alongside: the feed is the thing
   * the visitor came for, and two queries at once only make both of them
   * slower. The picker opens with the counts already there.
   */
  loadCategoryCounts();
}

function mount() {
  /* Nothing to do on first activation — search binds per render. */
}

function unmount() {
  unbindSearch?.();
  unbindSearch = null;
  unbindTopSearch?.();
  unbindTopSearch = null;
  document.removeEventListener("keydown", escapeHandler);
  escapeHandler = null;
  if (inFlight) {
    inFlight.abort();
    inFlight = null;
  }
}

defineService({ id: "feed", render: renderFeed, mount, unmount });
