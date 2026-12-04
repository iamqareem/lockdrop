import test from "node:test";
import assert from "node:assert/strict";
import { verifyTonPayment, expectedUnits } from "../functions/_lib/ton.js";

const WALLET = "UQDAo614MDmMmFE8izbA5n9dhNsyVssqSY1oPCLKiw5Tv4pB";
const env = { TON_WALLET_ADDRESS: WALLET, TONAPI_TOKEN: "test-token" };

/** Builds a fetch stub returning the given TonAPI events. */
function fetchWith(events, status = 200) {
  return async (url, init) => {
    assert.match(url, /tonapi\.io\/v2\/accounts\//);
    assert.equal(init.headers.authorization, "Bearer test-token");
    return { ok: status < 400, status, json: async () => ({ events }) };
  };
}

function nativeEvent({ amount = "5000000000", comment = "drop-123", recipient = WALLET } = {}) {
  return {
    event_id: "event-1",
    actions: [
      {
        type: "TonTransfer",
        ton_transfer: { recipient: { address: recipient }, amount, comment },
      },
    ],
  };
}

function jettonEvent(symbol, amount, comment = "drop-123") {
  return {
    event_id: "event-2",
    actions: [
      {
        type: "JettonTransfer",
        jetton_transfer: {
          recipient: { address: WALLET },
          amount,
          comment,
          jetton: { symbol },
        },
      },
    ],
  };
}

test("accepts a matching native GRAM payment", async () => {
  const result = await verifyTonPayment(
    env,
    { dropId: "drop-123", token: "GRAM", amount: "5", fetchImpl: fetchWith([nativeEvent()]) }
  );
  assert.equal(result.ok, true);
  assert.equal(result.token, "GRAM");
  assert.equal(result.txHash, "event-1");
});

test("accepts a matching USDT jetton payment", async () => {
  const result = await verifyTonPayment(
    env,
    { dropId: "drop-123", token: "USDT", amount: "8", fetchImpl: fetchWith([jettonEvent("USDT", "8000000")]) }
  );
  assert.equal(result.ok, true);
  assert.equal(result.token, "USDT");
});

test("rejects a transfer to a different wallet", async () => {
  const other = "UQD1111111111111111111111111111111111111111111111";
  const result = await verifyTonPayment(
    env,
    { dropId: "drop-123", token: "GRAM", amount: "5", fetchImpl: fetchWith([nativeEvent({ recipient: other })]) }
  );
  assert.equal(result.ok, false);
});

test("rejects an underpaid transfer", async () => {
  const result = await verifyTonPayment(
    env,
    { dropId: "drop-123", token: "GRAM", amount: "5", fetchImpl: fetchWith([nativeEvent({ amount: "1000000000" })]) }
  );
  assert.equal(result.ok, false);
});

test("rejects a transfer whose comment is for another drop", async () => {
  const result = await verifyTonPayment(
    env,
    { dropId: "drop-123", token: "GRAM", amount: "5", fetchImpl: fetchWith([nativeEvent({ comment: "drop-999" })]) }
  );
  assert.equal(result.ok, false);
});

test("rejects tokens outside the allowlist", async () => {
  const result = await verifyTonPayment(
    env,
    { dropId: "drop-123", token: "ETH", amount: "5", fetchImpl: fetchWith([nativeEvent()]) }
  );
  assert.equal(result.ok, false);
  assert.match(result.reason, /GRAM, USDT and USDC/);
});

test("fails cleanly when the wallet is not configured", async () => {
  const result = await verifyTonPayment(
    {},
    { dropId: "drop-123", token: "GRAM", amount: "5", fetchImpl: fetchWith([nativeEvent()]) }
  );
  assert.equal(result.ok, false);
  assert.match(result.reason, /not configured/);
});

test("converts decimal amounts to exact atomic units", () => {
  assert.equal(expectedUnits("5", 9), 5000000000n);
  assert.equal(expectedUnits("8", 6), 8000000n);
  assert.equal(expectedUnits("3.25", 6), 3250000n);
  assert.equal(expectedUnits("0.000000001", 9), 1n);
  assert.equal(expectedUnits("bad", 9), null);
  assert.equal(expectedUnits("0", 9), null);
});

test("reports a pending payment when no event matches yet", async () => {
  const result = await verifyTonPayment(
    env,
    { dropId: "drop-123", token: "GRAM", amount: "5", fetchImpl: fetchWith([]) }
  );
  assert.equal(result.ok, false);
  assert.equal(result.pending, true);
});
