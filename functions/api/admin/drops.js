import { json, fail, readJson } from "../../_lib/http.js";
import { isAdmin, rateLimit } from "../../_lib/auth.js";
import { execute } from "../../_lib/turso.js";
import { seal } from "../../_lib/crypto.js";
import { generateDropId, toPublicDrop } from "../../_lib/drops.js";
import { CATEGORY_BY_ID } from "../../_lib/verify/categories.js";
import { TON_ALLOWED_TOKENS } from "../../_lib/ton.js";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const UNLOCK_MODES = new Set(["paid_ad", "paid_pure", "free_ad"]);
const TON_SELLER = /^(UQ|EQ|kQ|0Q)[A-Za-z0-9_-]{46}$|^0:[0-9a-fA-F]{64}$/;

const onRequestPost = async ({ request, env }) => {
  const limit = rateLimit(request, env, "admin-publish", 30, 60 * 60 * 1000);
  if (!limit.ok) {
    return fail("Too many publishes. Try again later.", 429, {
      retryAfter: limit.retryAfter,
    });
  }

  if (!(await isAdmin(request, env))) {
    return fail("Admin authorisation required.", 401);
  }
  const body = await readJson(request);
  const title = (body?.title || "").trim();
  const targetUrl = (body?.url || "").trim();
  const categoryId = (body?.categoryId || "download").trim();
  const roadmapSlug = (body?.roadmapSlug || "").trim();
  const stepSlug = (body?.stepSlug || "").trim();
  const unlockMode = String(body?.unlockMode || "free_ad").trim();
  if (
    roadmapSlug.length > 80 || stepSlug.length > 120 ||
    (roadmapSlug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(roadmapSlug)) ||
    (stepSlug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(stepSlug))
  ) {
    return fail("Invalid roadmap placement.");
  }
  if (title.length < 3 || title.length > 120) {
    return fail("Give the drop a title between 3 and 120 characters.");
  }
  if (!targetUrl || targetUrl.length > 2048) {
    return fail("A valid target link is required.");
  }
  if (!CATEGORY_BY_ID.has(categoryId)) {
    return fail("Choose a valid category.");
  }
  if (!UNLOCK_MODES.has(unlockMode)) {
    return fail("Unknown unlock mode.");
  }

  const isFree = unlockMode === "free_ad";
  let tokenSymbol = isFree ? "GRAM" : String(body?.tokenSymbol || "GRAM").trim().toUpperCase();
  let tokenDecimals = tokenSymbol === "GRAM" ? 9 : 6;
  let price = isFree ? "0" : String(body?.price ?? "0").trim();
  let sellerWallet = ZERO_ADDRESS;
  if (!isFree) {
    if (!TON_ALLOWED_TOKENS[tokenSymbol]) {
      return fail("Only GRAM, USDT and USDC are accepted.");
    }
    const allowed = tokenSymbol === "GRAM" ? ["3", "5"] : ["8"];
    if (!allowed.includes(price)) {
      return fail(
        tokenSymbol === "GRAM" ? "The GRAM price must be 3 or 5." : "The price is 8 USDT/USDC."
      );
    }
    const tonSeller = String(body?.sellerWallet || env.TON_WALLET_ADDRESS || "").trim();
    if (!TON_SELLER.test(tonSeller)) {
      return fail("A valid TON payout wallet is required.");
    }
    sellerWallet = tonSeller;
  }

  const id = generateDropId();
  const sealed = await seal(env, id, targetUrl);
  const createdAt = (/* @__PURE__ */ new Date()).toISOString();
  const reason = "Platform-published drop, curated by the Fossgram team.";
  const isAdminAd = isFree ? 1 : 0;
  try {
    await execute(
      env,
      `INSERT INTO drops (
         id, title, summary, category_id, category, seller_wallet,
         token_address, token_symbol, token_decimals, price, unlock_mode, verdict,
         verdict_reason, verdict_score, verdict_source, is_admin_ad,
         status, created_at, roadmap_slug, step_slug
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
      [
        id,
        title,
        reason,
        categoryId,
        CATEGORY_BY_ID.get(categoryId).label,
        sellerWallet,
        ZERO_ADDRESS,
        tokenSymbol,
        tokenDecimals,
        price,
        unlockMode,
        "Trusted",
        reason,
        0,
        "platform",
        isAdminAd,
        createdAt,
        roadmapSlug,
        stepSlug
      ]
    );
    await execute(
      env,
      "INSERT INTO drop_secrets (drop_id, ciphertext, iv) VALUES (?, ?, ?)",
      [id, sealed.ciphertext, sealed.iv]
    );
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Could not publish the drop.", 500);
  }
  const row = {
    id,
    title,
    summary: reason,
    category_id: categoryId,
    category: CATEGORY_BY_ID.get(categoryId).label,
    seller_wallet: sellerWallet,
    token_address: ZERO_ADDRESS,
    token_symbol: tokenSymbol,
    token_decimals: tokenDecimals,
    price,
    unlock_mode: unlockMode,
    verdict: "Trusted",
    verdict_reason: reason,
    verdict_score: 0,
    verdict_source: "platform",
    is_admin_ad: isAdminAd,
    status: "active",
    created_at: createdAt,
    roadmap_slug: roadmapSlug,
    step_slug: stepSlug
  };
  return json({ drop: toPublicDrop(row) }, 201);
};
export {
  onRequestPost
};
