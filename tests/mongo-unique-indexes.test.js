import "dotenv/config";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";

import { connectDatabase } from "../src/config/database.js";
import { createMongoPaymentStore } from "../src/services/mongoPaymentStore.js";

const store = createMongoPaymentStore();

const createTestPayment = () => {
  const id = randomUUID();

  return {
    orderId: `TEST-${id}`,
    provider: "test-only",
    subscriberId: `SUB-${id}`,
    amount: 20000,
    receiptNumber: `REC-${id}`,
    transactionId: `TR-${id}`,
    notes: "AeD",
  };
};

try {
  await connectDatabase();

  const payment = createTestPayment();

  // Reserve original payment
  const first = await store.reserveConfirmation(payment);

  console.log("Original payment:", first);

  // Duplicate receipt number
  const second = await store.reserveConfirmation({
    ...createTestPayment(),
    receiptNumber: payment.receiptNumber,
  });

  console.log("Duplicate receipt:", second);

  // Duplicate transaction number
  const third = await store.reserveConfirmation({
    ...createTestPayment(),
    transactionId: payment.transactionId,
  });

  console.log("Duplicate transaction:", third);

  if (
    first.allowed !== true ||
    second.allowed !== false ||
    third.allowed !== false
  ) {
    throw new Error("Unique indexes test failed");
  }

  console.log("[TEST] Unique indexes passed");

} catch (error) {
  console.error(error.message);
  process.exitCode = 1;

} finally {
  await mongoose.disconnect();
}