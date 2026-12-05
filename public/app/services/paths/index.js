/**
 * Paths view — a browseable catalog of learning paths.
 *
 * The catalog is the static manifest already fetched by the roadmap service;
 * this view only presents it. Selecting a bundle hands the slug back to the
 * feed service over the bus, which activates the existing path rail.
 */
import { defineService } from "../../core/service.js";
import { renderShell } from "../../core/shell.js";
import { bus } from "../../core/bus.js";
import { escapeHtml } from "../../util.js";
import { icon } from "../../icons.js";
import { loadManifest } from "../roadmap/index.js";

const pathsState = { roadmaps: [], loading: true, error: "" };

function cardHtml(roadmap) {
  const steps = roadmap.steps?.length ?? 0;
  return `
    <button type="button" class="paths-card" data-open-path="${escapeHtml(roadmap.slug)}">
      <span class="paths-card-top">
        <span class="paths-card-icon">${icon("paths", "", 16)}</span>
        <span class="paths-card-count mono">${steps} ${steps === 1 ? "step" : "steps"}</span>
      </span>
      <span class="paths-card-title">${escapeHtml(roadmap.title)}</span>
      <span class="paths-card-summary">${escapeHtml(roadmap.summary || "")}</span>
      <span class="paths-card-action">Open path ${icon("arrowRight", "", 13)}</span>
    </button>`;
}

function bodyHtml() {
  if (pathsState.loading) {
    return `<div class="paths-grid"><div class="skeleton" style="height:150px"></div></div>`;
  }
  if (pathsState.error) {
    return `<div class="panel">${escapeHtml(pathsState.error)}</div>`;
  }
  if (!pathsState.roadmaps.length) {
    return `<div class="panel">No learning paths are available yet.</div>`;
  }
  return `<div class="paths-grid">${pathsState.roadmaps.map(cardHtml).join("")}</div>`;
}

function render() {
  renderShell("paths", `
    <section class="narrow paths-view">
      <div class="paths-head">
        <p class="prompt-ask">Learning paths</p>
        <p class="muted tiny">Pick a path and follow its pieces in order.</p>
      </div>
      ${bodyHtml()}
    </section>`);

  document.querySelectorAll("[data-open-path]").forEach((btn) => {
    btn.addEventListener("click", () => {
      bus.emit("paths:open", btn.getAttribute("data-open-path"));
    });
  });
}

async function load() {
  pathsState.loading = true;
  pathsState.error = "";
  render();
  try {
    const manifest = await loadManifest();
    pathsState.roadmaps = manifest?.roadmaps ?? [];
  } catch {
    pathsState.error = "The path catalog could not be loaded.";
  } finally {
    pathsState.loading = false;
    render();
  }
}

defineService({ id: "paths", render: (slug) => {
  if (slug) {
    // Deep link: activate that path immediately in the feed.
    bus.emit("paths:open", slug);
    return;
  }
  void load();
} });
