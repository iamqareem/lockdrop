import test from "node:test";
import assert from "node:assert/strict";
import {
  requiresPostback,
  valuedPostback,
  secretMatches
} from "../functions/_lib/ads.js";

const params = (obj) => new URLSearchParams(obj);

test("postback verification is opt-in", () => {
  assert.equal(requiresPostback({}), false);
  assert.equal(requiresPostback({ ADS_POSTBACK_SECRET: "  " }), false);
  assert.equal(requiresPostback({ ADS_POSTBACK_SECRET: "abc" }), true);
});

test("only a valued Monetag event is a reward", () => {
  assert.equal(valuedPostback(params({ reward_event_type: "valued" })), true);
  assert.equal(valuedPostback(params({ reward_event_type: "VALUED" })), true);
  assert.equal(valuedPostback(params({ reward_event_type: "non_valued" })), false);
  assert.equal(valuedPostback(params({})), false);
});

test("postback secrets are compared exactly", () => {
  assert.equal(secretMatches("abc123", "abc123"), true);
  assert.equal(secretMatches("abc124", "abc123"), false);
  assert.equal(secretMatches("", "abc123"), false);
  assert.equal(secretMatches("abc123", ""), false);
});
