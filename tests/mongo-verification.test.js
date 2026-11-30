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

  // Reserve payment
  const reservation = await store.reserveConfirmation(payment);

  if (!reservation.allowed) {
    throw new Error("Reservation failed");
  }

  console.log("Before:", reservation.status);

  // Simulate connection error
  const result = await store.markVerificationRequired(
    payment.orderId,
    "CONNECTION_TIMEOUT"
  );

  console.log("After:", result.status);
  console.log("Reason:", result.reason);

} catch (error) {
  console.error(error.message);
  process.exitCode = 1;

} finally {
  await mongoose.disconnect();
}