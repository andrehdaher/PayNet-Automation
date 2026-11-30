import "dotenv/config";
import mongoose from "mongoose";

import { connectDatabase } from "../src/config/database.js";
import { createMongoPaymentStore } from "../src/services/mongoPaymentStore.js";

const store = createMongoPaymentStore();

const orderId =
  "TEST-9caeee74-75b8-4a8c-8627-8c7c94ef81bd";

try {
  await connectDatabase();

  const payment = await store.getPayment(orderId);

  if (
    !payment ||
    payment.provider !== "test-only" ||
    payment.status !== "verification_required"
  ) {
    throw new Error("Invalid test payment");
  }

  console.log("Before:", payment.status);

  // Simulate a verified financial receipt
  const receipt = {
    success: true,
    status: "completed",
    provider: payment.provider,
    subscriberId: payment.subscriber_id,
    amount: payment.amount,
    receiptNumber: payment.receipt_number,
    transactionId: payment.transaction_id,
    recordNumber: "TEST-RECORD-001",
  };

  const result = await store.markReconciledCompleted(
    orderId,
    receipt
  );

  console.log("After:", result.status);
  console.log("Record number:", result.record_number);
  console.log("Stage:", result.stage);

  // Check whether the subscriber is still blocked
  const unresolved = await store.getUnresolvedPayment(
    payment.provider,
    payment.subscriber_id
  );

  console.log("Unresolved payment:", unresolved);

  if (
    result.status !== "completed" ||
    result.record_number !== receipt.recordNumber ||
    unresolved !== null
  ) {
    throw new Error("Reconciliation test failed");
  }

  console.log("[TEST] Reconciliation passed");

} catch (error) {
  console.error(error.message);
  process.exitCode = 1;

} finally {
  await mongoose.disconnect();
}