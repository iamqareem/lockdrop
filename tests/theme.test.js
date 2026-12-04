import test from "node:test";
import assert from "node:assert/strict";
import { state } from "../public/app/state.js";

test("dark mode is the default when no preference is stored", () => {
  assert.equal(state.isDarkMode, true);
});
