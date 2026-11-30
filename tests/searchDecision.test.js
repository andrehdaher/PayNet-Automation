import test from "node:test";
import assert from "node:assert/strict";
import { handleSearchResults } from "../src/utils/searchDecision.js";
const row = { phone: "134735041" };
test("one verified result is eligible for preparation", () => {
  assert.equal(handleSearchResults([row], 1).status, "ready_for_payment");
});
test("no result or multiple results go to manual review", () => {
  assert.equal(handleSearchResults([], 0).reason, "SUBSCRIBER_NOT_FOUND");
  assert.equal(handleSearchResults([row], 6).reason, "MULTIPLE_SUBSCRIBERS_FOUND");
});
test("unknown or inconsistent totals never enable automatic payment", () => {
  assert.equal(handleSearchResults([row]).status, "manual_required");
  assert.equal(handleSearchResults([], 1).status, "manual_required");
  assert.equal(handleSearchResults([row], 0).status, "manual_required");
});
