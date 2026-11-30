import "dotenv/config";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";

import { connectDatabase } from "../src/config/database.js";
import { createMongoPaymentStore } from "../src/services/mongoPaymentStore.js";

const store = createMongoPaymentStore();

try {
  await connectDatabase();

  const oldPayment = await store.getPayment(
    "TEST-9caeee74-75b8-4a8c-8627-8c7c94ef81bd"
  );

  if (
    !oldPayment ||
    oldPayment.provider !== "test-only" ||
    oldPayment.status !== "verification_required"
  ) {
    throw new Error("Invalid test payment");
  }

  // Find unresolved payment
  const unresolved = await store.getUnresolvedPayment(
    oldPayment.provider,
    oldPayment.subscriber_id
  );

  console.log("Unresolved payment:", unresolved?.status);

  const id = randomUUID();

  const newPayment = {
    orderId: `TEST-${id}`,
    provider: oldPayment.provider,
    subscriberId: oldPayment.subscriber_id,
    amount: 30000,
    receiptNumber: `REC-${id}`,
    transactionId: `TR-${id}`,
    notes: "AeD",
  };

  // Same subscriber
  const first = await store.reserveConfirmation(newPayment);

  console.log("Same subscriber:", first);

  // Different subscriber
  const second = await store.reserveConfirmation({
    ...newPayment,
    subscriberId: `SUB-${randomUUID()}`,
  });

  console.log("Different subscriber:", second);

  if (
    unresolved?.status !== "verification_required" ||
    first.allowed !== false ||
    second.allowed !== true
  ) {
    throw new Error("Subscriber guard test failed");
  }

  console.log("[TEST] Subscriber guard passed");

} catch (error) {
  console.error(error.message);
  process.exitCode = 1;

} finally {
  await mongoose.disconnect();
}