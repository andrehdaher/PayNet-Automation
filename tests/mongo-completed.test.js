import "dotenv/config";
import mongoose from "mongoose";

import { connectDatabase } from "../src/config/database.js";

import {
  createMongoPaymentStore,
} from "../src/services/mongoPaymentStore.js";

const store = createMongoPaymentStore();

const orderId =
  "TEST-2bea87f7-f4b2-4d37-bd8f-519e1e07e4fa";

try {
  await connectDatabase();

  const payment = await store.getPayment(orderId);

  if (!payment) {
    throw new Error("Payment not found");
  }

  if (payment.provider !== "test-only") {
    throw new Error("Not a test payment");
  }

  console.log("Before:", payment.status);

  const receipt = {
    success: true,
    status: "completed",
    provider: payment.provider,
    subscriberId: payment.subscriber_id,
    amount: payment.amount,
    receiptNumber: payment.receipt_number,
    transactionId: payment.transaction_id,
    recordNumber: null,
  };

  const result = await store.markCompleted(
    orderId,
    receipt
  );

  console.log("After:", result.status);

  console.log("Completed at:", result.completed_at);

} catch (error) {
  console.error(error.message);
  process.exitCode = 1;

} finally {
  await mongoose.disconnect();
}