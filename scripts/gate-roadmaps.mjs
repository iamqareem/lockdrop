#!/usr/bin/env node
/**
 * Apply roadmap payment gating to the live database.
 *
 * Seeding publishes steps as free drops; gating is a separate, explicit step
 * so it is easy to see which paths are paid. Pricing is defined in
 * scripts/kb-gating.json and enforced again by /api/unlock.
 *
 *   node scripts/gate-roadmaps.mjs
 */
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const gating = JSON.parse(readFileSync(join(root, "scripts", "kb-gating.json"), "utf8"));
const wallet = "UQDAo614MDmMmFE8izbA5n9dhNsyVssqSY1oPCLKiw5Tv4pB";

const sql = [];
for (const [slug, rule] of Object.entries(gating)) {
  const mode = String(rule.unlockMode || "paid_pure");
  const token = String(rule.tokenSymbol || "GRAM").toUpperCase();
  const price = String(rule.price || "5");
  if (!["paid_pure", "paid_ad"].includes(mode) || !["GRAM", "USDT", "USDC"].includes(token)) {
    throw new Error(`Invalid gating rule for ${slug}`);
  }
  const decimals = token === "GRAM" ? 9 : 6;
  sql.push(
    `UPDATE drops SET unlock_mode='${mode}', token_symbol='${token}', ` +
      `token_decimals=${decimals}, price='${price}', seller_wallet='${wallet}' ` +
      `WHERE roadmap_slug='${slug}';`
  );
}

if (!sql.length) {
  console.log("No gating rules configured.");
  process.exit(0);
}

const out = execFileSync("turso", ["db", "shell", "lockdrop", sql.join("\n")], {
  cwd: root,
  encoding: "utf8",
});
console.log("Applied gating:\n" + sql.join("\n"));
console.log(out.trim());
