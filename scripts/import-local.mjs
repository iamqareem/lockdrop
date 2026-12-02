#!/usr/bin/env node
/**
 * Import ONE roadmap from local markdown files. No network, no OAuth, no
 * third-party CLI. Nothing here can touch your Google account.
 *
 * Layout:
 *   content/roadmaps/<roadmap-slug>/*.md     one file per step
 *   content/master-index.md                  optional stage-label reference
 *
 * Each step file may declare front matter (`id`, `slug`, `title`, `summary`,
 * `track`, `url`). `url` is the sealed destination revealed on unlock.
 * Summaries and stage names can be curated in scripts/kb-summaries.json and
 * scripts/kb-stages.json.
 *
 *   node scripts/import-local.mjs "my-roadmap"
 */
import { writeFileSync, mkdirSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, "public", "data", "roadmaps.json");
const SUMMARIES = join(root, "scripts", "kb-summaries.json");
const STAGES = join(root, "scripts", "kb-stages.json");
const CONTENT = join(root, "content", "roadmaps");
const INDEX = join(root, "content", "master-index.md");

const target = process.argv[2];
if (!target) {
  console.error("Usage: node scripts/import-local.mjs <roadmap-slug>");
  process.exit(1);
}
const roadmapSlug = target.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const dir = join(CONTENT, roadmapSlug);
if (!existsSync(dir)) {
  console.error(`No local roadmap folder: ${dir}`);
  process.exit(1);
}

const overrides = existsSync(SUMMARIES) ? JSON.parse(readFileSync(SUMMARIES, "utf8")) : {};
const stageOverrides = existsSync(STAGES) ? JSON.parse(readFileSync(STAGES, "utf8")) : {};
const indexText = existsSync(INDEX) ? readFileSync(INDEX, "utf8").replace(/^\uFEFF/, "") : "";

function frontMatter(text) {
  if (!text.startsWith("---")) return {};
  const end = text.indexOf("\n---", 4);
  if (end === -1) return {};
  const out = {};
  for (const line of text.slice(4, end).split("\n")) {
    const m = line.match(/^([a-zA-Z_-]+):\s*(.*)$/);
    if (!m) continue;
    let value = m[2].trim();
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    else if (value.startsWith("[") && value.endsWith("]")) value = value.slice(1, -1).split(",").map((s) => s.trim());
    out[m[1]] = value;
  }
  return out;
}

function stepNumber(file, fm, position, markdown) {
  const fromId = String(fm.id ?? "").match(/(\d+)$/);
  if (fromId) return { n: Number(fromId[1]), indexContext: `id:${fm.id}` };
  const fromName = file.match(/^(\d{1,3})[\s.-]/);
  if (fromName) return { n: Number(fromName[1]), indexContext: "filename" };
  const fromChapter = file.match(/Ch(?:apter)?\.?\s*(\d{1,3})/i);
  if (fromChapter) return { n: Number(fromChapter[1]), indexContext: "chapter-in-filename" };
  const fromTopic = markdown.match(/Topic\s+(\d{3})/i);
  if (fromTopic) return { n: Number(fromTopic[1]) - 50, indexContext: "exam-topic" };
  return { n: position + 1, indexContext: "listing-order" };
}

function overview(text) {
  for (const line of text.split("\n")) {
    const m = line.match(/^>\s*\*\*(.+?):\*\*\s*(.+)$/);
    if (m) return m[2].trim().replace(/\*/g, "").slice(0, 250);
  }
  for (const line of text.split("\n")) {
    const scoped = line.match(/^\*\*🎯 Scope:\*\*\s*(.+)$/);
    if (scoped) return scoped[1].trim().replace(/\*/g, "").slice(0, 250);
  }
  for (const line of text.split("\n")) {
    if (line.startsWith("> ") && !line.startsWith("> **")) {
      return line.slice(2).trim().replace(/^[-*]\s*/, "").replace(/^\*\*[^:]+:\*\*\s*/, "").replace(/`/g, "").slice(0, 250);
    }
  }
  return "";
}

function pickTitle(fm, markdown, fileName) {
  const h1 = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? "";
  const fromHeading = h1.replace(/^[^\x00-\x7F]+\s*/, "").replace(/^Module\s*\d+\s*:\s*/i, "").trim();
  const fmTitle = String(fm.title ?? "");
  const broken = !fmTitle || fmTitle.endsWith("…") || fmTitle.length > 90;
  return broken && fromHeading ? fromHeading : fmTitle || fromHeading || fileName.replace(/\.md$/, "");
}

function stageFromIndex(track, source) {
  const lines = indexText.split("\n").map((line) => line.trim());
  if (/network/i.test(track)) return source || lines.find((l) => /^\d+\.\s+Networking/i.test(l))?.replace(/^\d+\.\s+/, "") || "Networking";
  if (/linux/i.test(track)) return lines.find((l) => /^LPIC-1:/i.test(l))?.replace(/:$/, "") || "Linux Engineer Track";
  return source || lines.find((l) => /^\d+\.\s+/.test(l))?.replace(/^\d+\.\s+/, "") || track || "The path";
}

const names = readdirSync(dir).filter((name) => name.endsWith(".md")).sort();
if (!names.length) {
  console.error(`No markdown files found in ${dir}`);
  process.exit(1);
}

const entries = names.map((name, position) => {
  const markdown = readFileSync(join(dir, name), "utf8");
  const fm = frontMatter(markdown);
  const { n, indexContext } = stepNumber(name, fm, position, markdown);
  const padded = String(n).padStart(2, "0");
  const id = String(fm.id ?? `${roadmapSlug}-${padded}`);
  const slug = String(fm.slug ?? id).replace(/-+$/, "");
  const url = String(fm.url ?? fm.viewUrl ?? "").trim();
  return {
    n, indexContext, id, slug,
    title: pickTitle(fm, markdown, name),
    summary: overrides[slug] || String(fm.summary ?? "") || overview(markdown),
    source: String(fm.source ?? ""),
    track: String(fm.track ?? ""),
    url,
  };
}).sort((a, b) => a.n - b.n);

const withoutUrl = entries.filter((s) => !s.url);
if (withoutUrl.length) {
  console.error(`${withoutUrl.length} step(s) have no url/viewUrl in front matter: ${withoutUrl.slice(0, 3).map((s) => s.slug).join(", ")}`);
  process.exit(1);
}

const track = entries[0]?.track ?? "";
const stage = stageOverrides[roadmapSlug] || stageFromIndex(track, entries[0]?.source ?? "");
const roadmap = {
  id: roadmapSlug,
  slug: roadmapSlug,
  title: target,
  track,
  summary: `The ${target} path.`,
  stages: [{ index: 1, name: stage, from: 1, to: entries.length }],
  steps: entries,
};

const existing = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : { roadmaps: [] };
const others = (existing.roadmaps ?? []).filter((r) => r.slug !== roadmap.slug);
const all = [...others, roadmap].sort((a, b) => a.slug.localeCompare(b.slug));
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({ roadmaps: all }, null, 2));
console.log(`wrote ${OUT}`);
console.log(`${entries.length} steps, order ${entries.map((s) => s.n).join(",")}`);
console.log("SEED_JSON=" + JSON.stringify(entries.map((s) => ({
  stepSlug: s.slug, title: s.title, url: s.url, summary: s.summary,
}))));
