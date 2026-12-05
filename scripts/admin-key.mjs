#!/usr/bin/env node
/**
 * Provision the admin passphrase.
 *
 *   node scripts/admin-key.mjs generate
 *   node scripts/admin-key.mjs set "your memorable passphrase"
 *   node scripts/admin-key.mjs derive "your memorable passphrase"
 *
 * The passphrase itself is never written to disk or sent to the server. Only
 * its PBKDF2-derived key is uploaded as the ADMIN_KEY Pages secret.
 */
import { randomInt, pbkdf2Sync } from "node:crypto";
import { execFileSync } from "node:child_process";

const SALT = "fossgram-admin-v1";
const ITERATIONS = 210000;
const WORDS = `amber anchor atlas aurora basalt beacon birch bloom
brass breeze canyon cedar comet coral crystal dawn
delta dune ember falcon fern frost granite harbor
hazel helix horizon ivory jade juniper kelp lagoon
lantern lava maple marble meadow mist moss nectar
nova oak opal orbit orchid pebble pine prism quarry
quartz raven reef ridge sailor sage sandstone shadow
silver slate sparrow summit timber tidal velvet willow`
  .split(/\s+/)
  .filter(Boolean);

if (new Set(WORDS).size !== WORDS.length) {
  throw new Error("The admin word list contains duplicates.");
}

const action = process.argv[2] || "";
let passphrase = "";

if (action === "generate") {
  passphrase = Array.from({ length: 8 }, () => WORDS[randomInt(WORDS.length)]).join("-");
} else if (action === "set" || action === "derive") {
  passphrase = process.argv.slice(3).join(" ").trim();
  if (!passphrase) {
    console.error(`Usage: node scripts/admin-key.mjs ${action} "passphrase"`);
    process.exit(1);
  }
} else {
  console.error(
    "Usage: node scripts/admin-key.mjs generate | set \"passphrase\" | derive \"passphrase\""
  );
  process.exit(1);
}

const key = pbkdf2Sync(passphrase, SALT, ITERATIONS, 32, "sha256").toString("base64url");

if (action === "derive") {
  console.log(key);
  process.exit(0);
}

execFileSync(
  "npx",
  ["wrangler", "pages", "secret", "put", "ADMIN_KEY", "--project-name=lockdrop"],
  { input: `${key}\n`, stdio: ["pipe", "inherit", "inherit"] }
);

if (action === "generate") {
  console.log("\nSave this passphrase now — it cannot be recovered from the server:");
  console.log(`  ${passphrase}\n`);
} else {
  console.log("ADMIN_KEY updated.");
}
