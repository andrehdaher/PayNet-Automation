import assert from "node:assert/strict";

import {
  mkdtempSync,
  rmSync,
} from "node:fs";

import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  createPaymentStore,
} from "../src/services/paymentStore.js";

import {
  confirmWithGuard,
} from "../src/services/paymentGuard.js";

import {
  enqueuePayment,
} from "../src/services/paymentQueue.js";

// Temporary database
const dir = mkdtempSync(
  join(tmpdir(), "paynet-guard-")
);

const store = createPaymentStore(
  join(dir, "payments.sqlite")
);

// Simulated confirmation
const confirmation = {
  success: true,
  status: "awaiting_confirmation",
  subscriberId: "TEST-SUBSCRIBER",
  amount: 1,
  receiptNumber: "TEST-RECEIPT",
  transactionId: "TEST-TRANSACTION",
};

let requestCount = 0;

// Simulated successful payment
const mockConfirm = async () => {
  requestCount++;

  return {
    success: true,
    status: "completed",
    provider: "inet",
    subscriberId: confirmation.subscriberId,
    amount: confirmation.amount,
    receiptNumber: confirmation.receiptNumber,
    transactionId: confirmation.transactionId,
    recordNumber: "TEST-RECORD",
  };
};

const execute = (
  orderId,
  handler,
  data = confirmation
) => {
  return enqueuePayment("inet", () =>
    confirmWithGuard({
      store,
      orderId,
      provider: "inet",
      confirmation: data,
      sendAndVerify: handler,
    })
  );
};

try {
  // Test 1: Successful payment
  const first = await execute(
    "ORDER-001",
    mockConfirm
  );

  assert.equal(first.status, "completed");

  assert.equal(
    store.getPayment("ORDER-001").status,
    "completed"
  );

  // Test 2: Duplicate payment
  const duplicate = await execute(
    "ORDER-001",
    mockConfirm
  );

  assert.equal(duplicate.status, "blocked");

  assert.equal(
    duplicate.reason,
    "ORDER_ALREADY_EXISTS"
  );

  assert.equal(requestCount, 1);

  // Test 3: Simulate connection failure
  const failed = await execute(
    "ORDER-002",
    async () => {
      requestCount++;

      throw new Error("Connection timeout");
    },
    {
      ...confirmation,
      receiptNumber: "TEST-RECEIPT-002",
      transactionId: "TEST-TRANSACTION-002",
    }
  );

  assert.equal(
    failed.status,
    "verification_required"
  );

  assert.equal(
    store.getPayment("ORDER-002").status,
    "verification_required"
  );

  // Test 4: Prevent further payments
  const blocked = await execute(
    "ORDER-003",
    mockConfirm
  );

  assert.equal(blocked.status, "blocked");

  assert.equal(
    blocked.reason,
    "PROVIDER_BUSY_OR_UNRESOLVED"
  );

  assert.equal(requestCount, 2);

} finally {
  store.close();

  rmSync(dir, {
    recursive: true,
    force: true,
  });
}