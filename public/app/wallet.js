/**
 * TON wallet client.
 *
 * TON Connect is loaded from a pinned CDN bundle at runtime (no build step).
 * Native GRAM and USDT/USDC jetton transfers carry the drop id in the comment
 * so the backend can match a real transfer.
 */

/* ==========================================================================
 * TON — embedded wallets via TON Connect.
 *
 * The SDK is loaded from a CDN at runtime: no bundler, no npm dependency.
 * Payments use either native GRAM or a USDT/USDC jetton transfer, with the
 * drop id in the comment so the server can match the transfer to the drop.
 * ========================================================================== */

export const TON_WALLET = "UQDAo614MDmMmFE8izbA5n9dhNsyVssqSY1oPCLKiw5Tv4pB";
export const TON_TOKENS = Object.freeze({
  GRAM: { symbol: "GRAM", decimals: 9, price: "5" },
  USDT: { symbol: "USDT", decimals: 6, price: "8" },
  USDC: { symbol: "USDC", decimals: 6, price: "8" },
});

/** Errors from the wallet/SKD have a stable code for the UI to react to. */
export class WalletError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "WalletError";
    this.code = code;
  }
}

const TON_SDK_URL = "https://unpkg.com/@tonconnect/ui@5.0.4/dist/tonconnect-ui.min.js";
const TON_CORE_URL = "https://esm.sh/@ton/core@0.60.2";
const TONAPI = "https://tonapi.io/v2";

let tonUI = null;
let tonLoading = null;

/** True for a TON friendly address (UQ…/EQ…) or a raw 0:<64 hex> address. */
export function isTonAddress(value) {
  const v = String(value || "").trim();
  return /^(UQ|EQ|kQ|0Q)[A-Za-z0-9_-]{46}$/.test(v) || /^0:[0-9a-fA-F]{64}$/.test(v);
}

/** Lazy-loads the pinned SDK bundle and creates the singleton UI instance. */
export function initTon() {
  if (tonUI) return Promise.resolve(tonUI);
  if (tonLoading) return tonLoading;
  tonLoading = (async () => {
    if (!window.TON_CONNECT_UI) {
      await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = TON_SDK_URL;
        script.async = true;
        script.onload = resolve;
        script.onerror = () => reject(new WalletError("Could not load the TON Connect SDK.", "TON_SDK"));
        document.head.appendChild(script);
      });
    }
    const { TonConnectUI } = window.TON_CONNECT_UI;
    tonUI = new TonConnectUI({
      manifestUrl: `${window.location.origin}/tonconnect-manifest.json`,
    });
    return tonUI;
  })().catch((err) => {
    tonLoading = null;
    throw err;
  });
  return tonLoading;
}

/** Opens the embedded wallet picker and returns the connected address. */
export async function connectTon() {
  const ui = await initTon();
  if (!ui.connected) await ui.openModal();
  const address = ui.wallet?.account?.address;
  if (!address || !isTonAddress(address)) {
    throw new WalletError("No TON wallet was connected.", "REJECTED");
  }
  return address;
}

/** Restores a previous TON Connect session, or returns an empty string. */
export async function restoreTon() {
  try {
    const ui = await initTon();
    return ui.wallet?.account?.address || "";
  } catch {
    return "";
  }
}

/** Resolves the recipient's jetton-wallet address for a token symbol. */
async function tonJettonWallet(symbol) {
  const res = await fetch(`${TONAPI}/accounts/${encodeURIComponent(TON_WALLET)}/jettons`, {
    headers: { accept: "application/json" },
  });
  if (!res.ok) throw new WalletError("Could not resolve the token wallet.", "TON_API");
  const data = await res.json();
  const jetton = (data.jettons ?? []).find(
    (j) => String(j.jetton?.symbol ?? "").toUpperCase() === symbol.toUpperCase()
  );
  if (!jetton) throw new WalletError(`${symbol} is not available on this wallet.`, "TON_TOKEN");
  return { walletAddress: jetton.wallet_address?.address ?? "", decimals: jetton.jetton?.decimals ?? TON_TOKENS[symbol]?.decimals };
}

/**
 * Sends a payment to the configured TON wallet. Returns a reference (the
 * base64 message hash) the server uses to find and verify the transfer.
 */
export async function sendTonPayment({ token, price, dropId, onStatus }) {
  const selected = TON_TOKENS[String(token || "GRAM").toUpperCase()];
  if (!selected) throw new WalletError("Only GRAM, USDT and USDC are accepted.", "TON_TOKEN");
  const amount = String(price || selected.price);
  if (!/^\d+(\.\d+)?$/.test(amount) || Number(amount) <= 0) {
    throw new WalletError("Invalid payment amount.", "TON_AMOUNT");
  }

  const ui = await initTon();
  if (!ui.connected) throw new WalletError("Connect a TON wallet first.", "NO_WALLET");
  const status = onStatus || (() => {});

  let message;
  if (selected.symbol === "GRAM") {
    const { beginCell, toNano } = await import(TON_CORE_URL).catch(() => ({}));
    const nano = toNano
      ? toNano(amount).toString()
      : String(BigInt(Math.round(Number(amount) * 1e9)));
    // A native transfer needs an explicit memo or no server-side matcher can
    // tell which drop it pays for. Jettons already carry this in forward_payload.
    const payload = beginCell
      ? beginCell().storeUint(0, 32).storeStringTail(dropId).endCell().toBoc().toString("base64")
      : undefined;
    status(`Sending ${amount} GRAM — confirm in your wallet…`);
    message = payload
      ? { address: TON_WALLET, amount: nano, payload }
      : { address: TON_WALLET, amount: nano };
  } else {
    const { walletAddress, decimals } = await tonJettonWallet(selected.symbol);
    if (!walletAddress) throw new WalletError("Could not resolve the token wallet.", "TON_API");
    const { beginCell, Address, toNano } = await import(TON_CORE_URL);
    const units = BigInt(Math.round(Number(amount) * 10 ** decimals));
    const payload = beginCell()
      .storeUint(0x0f8a7ea5, 32)
      .storeUint(0, 64)
      .storeCoins(units)
      .storeAddress(Address.parse(TON_WALLET))
      .storeAddress(ui.wallet.account.address)
      .storeMaybeRef(null)
      .storeCoins(toNano("0.001"))
      .storeMaybeRef(beginCell().storeUint(0, 32).storeStringTail(dropId).endCell())
      .endCell()
      .toBoc()
      .toString("base64");
    status(`Sending ${amount} ${selected.symbol} — confirm in your wallet…`);
    message = {
      address: walletAddress,
      amount: toNano("0.05").toString(),
      payload,
    };
  }

  const result = await ui.sendTransaction({ messages: [message] });
  const bytes = new TextEncoder().encode(result.boc);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
