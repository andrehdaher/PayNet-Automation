import "dotenv/config";
import mongoose from "mongoose";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { connectDatabase } from "../src/config/database.js";
import { createMongoPaymentStore } from "../src/services/mongoPaymentStore.js";
import { getPaymentStatus } from "../src/services/paymentEngine.js";
import AutomationPayment from "../src/models/AutomationPayment.js";

const store = createMongoPaymentStore();

const id = randomUUID();

const payment = {
  orderId: `TEST-${id}`,
  provider: "test-only",
  subscriberId: `SUB-${id}`,
  phone: "4730893",
  amount: 20000,
  receiptNumber: `REC-${id}`,
  transactionId: `TR-${id}`,
};

try {
  await connectDatabase();

  // 1. Reserve test payment
  const reservation =
    await store.reserveConfirmation(payment);

  assert.equal(reservation.allowed, true);

  // 2. Read payment through Payment Engine
  const first = await getPaymentStatus(payment.orderId);

  console.log("Engine status:", first);

  assert.equal(first.status, "confirming");
  assert.equal(first.amount, payment.amount);

  // 3. Complete test payment
  await store.markCompleted(payment.orderId, {
    ...payment,
    success: true,
    status: "completed",
    recordNumber: null,
  });

  // 4. Read updated status through Payment Engine
  const second = await getPaymentStatus(payment.orderId);

  console.log("Updated engine status:", second);

  assert.equal(second.status, "completed");

  // 5. Remove only this test payment
  await AutomationPayment.deleteOne({
    order_id: payment.orderId,
    provider: "test-only",
  });

  console.log("[TEST] Engine integration passed");

} catch (error) {
  console.error("[TEST] Failed:", error.message);
  process.exitCode = 1;

} finally {
  await mongoose.disconnect();
}