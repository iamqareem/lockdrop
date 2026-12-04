/**
 * TON payment verification.
 *
 * The browser sends a payment to the configured wallet with the drop id in
 * the comment. The server never trusts the browser: it asks TonAPI for the
 * wallet's recent events and matches a real transfer by recipient, token,
 * amount and comment. Only GRAM (native TON), USDT and USDC are accepted.
 */

const TONAPI = "https://tonapi.io/v2";
const ALLOWED = Object.freeze({
  GRAM: { decimals: 9 },
  USDT: { decimals: 6 },
  USDC: { decimals: 6 },
});

/** Compare friendly (UQ…/EQ…) and raw (0:hex) addresses by their hash part. */
function sameAddress(a, b) {
  const key = (v) => {
    const s = String(v || "");
    if (/^0:/.test(s)) return s.slice(2).toLowerCase();
    try {
      // Friendly addresses base64-decode to: tag + workchain + 32-byte hash.
      const bytes = Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
      return Array.from(bytes.slice(2, 34))
        .map((x) => x.toString(16).padStart(2, "0"))
        .join("");
    } catch {
      return s.toLowerCase();
    }
  };
  return Boolean(a && b) && key(a) === key(b);
}

/** Exact decimal-string to atomic units — no floating point rounding. */
export function expectedUnits(amount, decimals) {
  const text = String(amount ?? "").trim();
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  const padded = (fraction + "0".repeat(decimals)).slice(0, decimals);
  const units =
    BigInt(whole || "0") * 10n ** BigInt(decimals) + BigInt(padded || "0");
  return units > 0n ? units : null;
}

function normalizeSymbol(value) {
  return String(value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * Looks for a matching transfer in the wallet's recent TonAPI events.
 * Returns { ok, reason, txHash, amount, token }.
 */
export async function verifyTonPayment(env, { dropId, token, amount, fetchImpl } = {}) {
  const wallet = (env.TON_WALLET_ADDRESS || "").trim();
  if (!wallet) return { ok: false, reason: "The TON wallet is not configured." };

  const symbol = String(token || "").toUpperCase() === "TON" ? "GRAM" : String(token || "").toUpperCase();
  const rule = ALLOWED[symbol];
  if (!rule) return { ok: false, reason: "Only GRAM, USDT and USDC are accepted." };
  const need = expectedUnits(amount, rule.decimals);
  if (need === null) return { ok: false, reason: "The stored price is invalid." };

  const doFetch = fetchImpl || fetch;
  const url = `${TONAPI}/accounts/${encodeURIComponent(wallet)}/events?limit=30`;
  const tonHeaders = {
    accept: "application/json",
    referer: "https://drops.ugaplex.com/",
    origin: "https://drops.ugaplex.com",
  };
  const authHeaders = env.TONAPI_TOKEN
    ? { authorization: `Bearer ${env.TONAPI_TOKEN}` }
    : {};
  let payload;
  try {
    let res = await doFetch(url, { headers: { ...tonHeaders, ...authHeaders } });
    // A stale/invalid key must not break verification: retry anonymously.
    let keyRejected = false;
    if (res.status === 401 && Object.keys(authHeaders).length) {
      keyRejected = true;
      res = await doFetch(url, { headers: tonHeaders });
    }
    if (!res.ok) {
      return {
        ok: false,
        reason:
          keyRejected && res.status === 429
            ? "TON API key was rejected and anonymous lookup is rate-limited."
            : `TON lookup failed (${res.status}).`
      };
    }
    payload = await res.json();
  } catch {
    return { ok: false, reason: "TON lookup unavailable. Try again shortly." };
  }

  for (const event of payload.events ?? []) {
    for (const action of event.actions ?? []) {
      const isTon = action.type === "TonTransfer";
      const isJetton = action.type === "JettonTransfer";
      if (!isTon && !isJetton) continue;
      const transfer = isTon ? action.ton_transfer : action.jetton_transfer;
      if (!transfer) continue;
      if (isJetton) {
        const jettonSymbol = normalizeSymbol(transfer.jetton?.symbol ?? "");
        if (jettonSymbol !== symbol && !jettonSymbol.includes(symbol)) continue;
      }
      const recipient = transfer.recipient?.address ?? transfer.recipient;
      if (!sameAddress(recipient, wallet)) continue;
      const comment = String(transfer.comment ?? "");
      if (!comment.includes(dropId)) continue;
      let paid;
      try {
        paid = BigInt(String(transfer.amount ?? "0"));
      } catch {
        continue;
      }
      if (paid < need) continue;
      return {
        ok: true,
        reason: "Payment verified on TON.",
        txHash: event.event_id || event.trace_id || "",
        amount: transfer.amount,
        token: symbol,
      };
    }
  }
  return { ok: false, reason: "No matching TON payment was found yet.", pending: true };
}

export { ALLOWED as TON_ALLOWED_TOKENS };
