import test from "node:test";
import assert from "node:assert/strict";
import { normalizePhone, formatProviderPhone } from "../src/utils/phoneUtils.js";

test("normalizes supported Hama number formats", () => {
  for (const phone of ["0134735041", "134735041", "013-4735041", "13-4735041", "013 4735041", "13 4735041", "4735041"]) {
    assert.equal(normalizePhone(phone), "4735041");
  }
});
test("preserves a seven-digit local number beginning with 13", () => {
  assert.equal(normalizePhone("1312345"), "1312345");
});
test("rejects malformed numbers and formats provider prefix", () => {
  assert.throws(() => normalizePhone("abc"));
  assert.throws(() => normalizePhone("0124735041"));
  assert.equal(formatProviderPhone("013-4735041", "13-"), "13-4735041");
});
