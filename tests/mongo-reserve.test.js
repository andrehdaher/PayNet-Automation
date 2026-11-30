import "dotenv/config";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";

import { connectDatabase } from "../src/config/database.js";
import { createMongoPaymentStore } from "../src/services/mongoPaymentStore.js";

const store = createMongoPaymentStore();

const id = randomUUID();

const payment = {
  orderId: `TEST-${id}`,
  provider: "test-only",
  subscriberId: `SUB-${id}`,
  amount: 20000,
  receiptNumber: `REC-${id}`,
  transactionId: `TR-${id}`,
  notes: "AeD",
};

try {
  await connectDatabase();

  // First reservation
  const first = await store.reserveConfirmation(payment);

  console.log("First reservation:", first);

  // Duplicate reservation
  const second = await store.reserveConfirmation(payment);

  console.log("Second reservation:", second);

  // Read payment from MongoDB
  const saved = await store.getPayment(payment.orderId);

  console.log("Saved payment:", saved);

} catch (error) {
  console.error(error.message);
  process.exitCode = 1;

} finally {
  await mongoose.disconnect();
}