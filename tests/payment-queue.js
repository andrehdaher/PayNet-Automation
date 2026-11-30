import assert from "node:assert/strict";

import {
  enqueuePayment,
  isProviderBusy,
} from "../src/services/paymentQueue.js";

const delay = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

const execution = [];

const mockPayment = async (orderId, duration) => {
  execution.push(`start-${orderId}`);

  await delay(duration);

  execution.push(`end-${orderId}`);

  return {
    success: true,
    orderId,
  };
};

// Test simultaneous payments
const payment1 = enqueuePayment("inet", () =>
  mockPayment("001", 1000)
);

const payment2 = enqueuePayment("inet", () =>
  mockPayment("002", 500)
);

const payment3 = enqueuePayment("inet", () =>
  mockPayment("003", 200)
);

assert.equal(isProviderBusy("inet"), true);

const results = await Promise.all([
  payment1,
  payment2,
  payment3,
]);

assert.deepEqual(execution, [
  "start-001",
  "end-001",
  "start-002",
  "end-002",
  "start-003",
  "end-003",
]);

// Test queue after a failed payment
const failed = enqueuePayment("inet", async () => {
  throw new Error("Simulated payment failure");
});

const next = enqueuePayment("inet", () =>
  mockPayment("004", 200)
);

await assert.rejects(
  failed,
  /Simulated payment failure/
);

const nextResult = await next;

assert.equal(nextResult.success, true);

assert.equal(isProviderBusy("inet"), false);

