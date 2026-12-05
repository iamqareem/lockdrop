#!/usr/bin/env node
/**
 * One-off migration: legacy POL drops become GRAM.
 *
 * The old EVM rows are all free roadmap steps, so the price stays the same;
 * only the symbol and decimals change. Idempotent — safe to run twice.
 *
 *   node scripts/migrate-gram.mjs
 */
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sql =
  "UPDATE drops SET token_symbol='GRAM', token_decimals=9 WHERE token_symbol='POL';";
const out = execFileSync("turso", ["db", "shell", "lockdrop", sql], {
  cwd: root,
  encoding: "utf8",
});
console.log("Migrated legacy POL drops to GRAM.");
console.log(out.trim());
