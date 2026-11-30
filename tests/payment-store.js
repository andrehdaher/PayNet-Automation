import {
  createPaymentStore,
} from "../src/services/paymentStore.js";

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(
  join(tmpdir(), "paynet-")
);

const file = join(dir, "payments.sqlite");

const payment = {
  orderId: "TEST-001",
  provider: "inet",
  subscriberId: "test-subscriber",
  amount: 1,
  receiptNumber: "test-receipt",
  transactionId: "test-transaction",
};

let store = createPaymentStore(file);

try {
  // Test first payment
  const first = store.reserveConfirmation(payment);

  assert.equal(first.allowed, true);

  // Test duplicate payment
  const duplicate = store.reserveConfirmation(payment);

  assert.equal(
    duplicate.reason,
    "ORDER_ALREADY_EXISTS"
  );

  // Test changing amount
  const conflict = store.reserveConfirmation({
    ...payment,
    amount: 2,
  });

  assert.equal(
    conflict.reason,
    "ORDER_ID_CONFLICT"
  );

  // Test another payment
  const another = store.reserveConfirmation({
    ...payment,
    orderId: "TEST-002",
  });

  assert.equal(
    another.reason,
    "PROVIDER_BUSY_OR_UNRESOLVED"
  );

  // Simulate connection failure
  store.markVerificationRequired(payment.orderId);

  // Simulate server restart
  store.close();

  store = createPaymentStore(file);

  const afterRestart =
    store.reserveConfirmation(payment);

  assert.equal(
    afterRestart.status,
    "verification_required"
  );

  assert.equal(
    store.reserveConfirmation({
      ...payment,
      orderId: "TEST-002",
    }).allowed,
    false
  );

} finally {
  store.close();

  rmSync(dir, {
    recursive: true,
    force: true,
  });
}