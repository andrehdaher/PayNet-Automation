import "dotenv/config";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";

import { connectDatabase } from "../src/config/database.js";
import { createMongoPaymentStore } from "../src/services/mongoPaymentStore.js";
import { confirmWithGuard } from "../src/services/paymentGuard.js";

const store = createMongoPaymentStore();

const createTestPayment = () => {
  const id = randomUUID();

  return {
    store,
    orderId: `TEST-${id}`,
    provider: "test-only",

    confirmation: {
      success: true,
      status: "awaiting_confirmation",
      subscriberId: `SUB-${id}`,
      amount: 20000,
      receiptNumber: `REC-${id}`,
      transactionId: `TR-${id}`,
    },
  };
};

try {
  await connectDatabase();

  // TEST 1: Successful payment

  const payment = createTestPayment();

  let sendCount = 0;

  const sendAndVerify = async () => {
    sendCount++;

    return {
      ...payment.confirmation,
      provider: payment.provider,
      status: "completed",
      recordNumber: null,
    };
  };

  const first = await confirmWithGuard({
    ...payment,
    sendAndVerify,
  });

  console.log("Success test:", first.status);

  assert.equal(first.status, "completed");

  const saved = await store.getPayment(payment.orderId);

  assert.equal(saved.status, "completed");


  // TEST 2: Duplicate payment

  const second = await confirmWithGuard({
    ...payment,
    sendAndVerify,
  });

  console.log("Duplicate test:", second.status);
  console.log("Reason:", second.reason);
  console.log("Send count:", sendCount);

  assert.equal(second.status, "blocked");
  assert.equal(sendCount, 1);


  // TEST 3: Connection failure

  const failedPayment = createTestPayment();

  const third = await confirmWithGuard({
    ...failedPayment,

    sendAndVerify: async () => {
      throw new Error("Connection timeout");
    },
  });

  console.log("Failure test:", third.status);

  const failedSaved = await store.getPayment(
    failedPayment.orderId
  );

  console.log("Database status:", failedSaved.status);
  console.log("Database reason:", failedSaved.reason);

  assert.equal(third.status, "verification_required");
  assert.equal(failedSaved.status, "verification_required");
  assert.equal(failedSaved.reason, "SEND_AND_VERIFY_FAILED");

  console.log("[TEST] All payment guard tests passed");

} catch (error) {
  console.error("[TEST] Failed:", error.message);
  process.exitCode = 1;

} finally {
  await mongoose.disconnect();
}