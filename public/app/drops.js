/**
 * Reading drops.
 *
 * These queries go straight to Turso from the browser — no Functions in the
 * path — using the read-only token in `public/turso.json`.
 *
 * The projection comes from `shared/drop.js`, which the browser and the
 * server imports too, so the two data paths cannot drift.
 */
import { query } from "./turso.js";
import { PUBLIC_DROP_COLUMNS, toPublicDrop } from "./shared/drop.js";

const COLUMNS = PUBLIC_DROP_COLUMNS.join(", ");

/**
 * The public drop feed, newest first.
 * `cursor` is the `created_at` of the last row from the previous page.
 */
export async function listDrops({
  category = "",
  cursor = "",
  limit = 40,
  roadmap = "",
  signal
} = {}) {
  const where = ["status = 'active'"];
  const args = [];

  if (cursor) {
    where.push("created_at < ?");
    args.push(cursor);
  }
  if (category) {
    where.push("category_id = ?");
    args.push(category);
  }
  // Path mode needs every step of ONE roadmap, not the newest N drops of
  // the whole feed. Without this filter, a growing feed silently hides
  // older roadmaps from the path view.
  if (roadmap) {
    where.push("roadmap_slug = ?");
    args.push(roadmap);
  }

  const rows = await query(
    `SELECT ${COLUMNS} FROM drops WHERE ${where.join(" AND ")} ORDER BY created_at DESC LIMIT ?`,
    [...args, limit + 1],
    { signal }
  );

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;

  return {
    drops: page.map(toPublicDrop),
    nextCursor: hasMore ? page[page.length - 1]?.created_at ?? null : null,
    hasMore,
  };
}

/**
 * Searches the feed.
 *
 * The browser reads Turso directly, so this is a query rather than a call to
 * the backend — the title, the summary and the category are all public.
 *
 * `signal` lets the caller cancel a search that has been superseded.
 */
export async function searchDrops({
  term = "",
  category = "",
  limit = 40,
  signal,
} = {}) {
  const where = ["status = 'active'"];
  const args = [];

  const needle = term.trim();
  if (needle) {
    where.push("(title LIKE ? OR summary LIKE ? OR category LIKE ?)");
    const like = `%${needle}%`;
    args.push(like, like, like);
  }
  if (category) {
    where.push("category_id = ?");
    args.push(category);
  }

  const rows = await query(
    `SELECT ${COLUMNS} FROM drops WHERE ${where.join(" AND ")} ` +
      "ORDER BY created_at DESC LIMIT ?",
    [...args, limit],
    { signal }
  );
  return { drops: rows.map(toPublicDrop), hasMore: rows.length >= limit };
}

/**
 * How many drops each category holds.
 *
 * The category picker shows these, so the counts are read once and cached
 * rather than fetched on every open.
 */
export async function countByCategory() {
  const rows = await query(
    "SELECT category_id AS id, count(*) AS n FROM drops " +
      "WHERE status = 'active' GROUP BY category_id"
  );
  const counts = {};
  for (const row of rows) {
    counts[String(row.id)] = Number(row.n ?? 0);
  }
  return counts;
}

/** A single drop's public metadata. */
export async function getDrop(id) {
  const rows = await query(`SELECT ${COLUMNS} FROM drops WHERE id = ? LIMIT 1`, [
    id,
  ]);
  return rows.length ? toPublicDrop(rows[0]) : null;
}
