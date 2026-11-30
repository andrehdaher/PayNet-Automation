import "dotenv/config";

import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

import {
  getProvider,
} from "../src/services/providerManager.js";

import {
  getHttpSession,
  removeHttpSession,
} from "../src/services/sessionManager.js";

import {
  createPaymentStore,
} from "../src/services/paymentStore.js";

import {
  enqueuePayment,
} from "../src/services/paymentQueue.js";

import {
  prepareHttpPayment,
  submitHttpPayment,
  confirmHttpPayment,
} from "../src/providers/inet/httpPayment.js";

import {
  normalizePhone,
} from "../src/utils/phoneUtils.js";

async function test() {
  const providerId = "inet";

  let store;
  let session;

  try {
    // Read arguments
    const phone = process.argv[2];
    const amount = Number(process.argv[3]);
    const orderId = process.argv[4];

    const live = process.argv.includes("--confirm");

    // Validate arguments
    if (!phone) {
      throw new Error("Phone number is required");
    }

    const normalizedPhone = normalizePhone(phone);

    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new Error("Invalid payment amount");
    }

    if (!orderId?.trim() || orderId.startsWith("--")) {
      throw new Error("Order ID is required");
    }

    if (!live) {
      return;
    }

    // Open persistent database
    store = createPaymentStore("data/payments.sqlite");

    await enqueuePayment(providerId, async () => {

      // STEP 1: Check duplicate order
      const existing = store.getPayment(orderId);

      if (existing) {
        return;
      }

      // STEP 2: Check unresolved payments
      const unresolved =
        store.getUnresolvedPayment(providerId);

      if (unresolved) {
        return;
      }

      // STEP 3: Get provider
      const { config, adapter } =
        getProvider(providerId);

      session = await getHttpSession(
        providerId,
        config.url
      );

      // STEP 4: Login

      await adapter.http.login(session, config);

      // STEP 5: Search subscriber

      const searchResult = await adapter.http.search(
        session,
        phone
      );

      if (
        !searchResult.success ||
        searchResult.status !== "ready_for_payment"
      ) {
        return;
      }

      const subscriber = searchResult.subscriber;

      if (normalizePhone(subscriber.phone) !== normalizedPhone) {
        throw new Error("Subscriber phone mismatch");
      }

      // STEP 6: Prepare payment
      const prepared = await prepareHttpPayment(
        session,
        subscriber,
        amount
      );

      // STEP 7: Submit preparation
      const confirmation = await submitHttpPayment(
        session,
        prepared
      );

      if (
        !confirmation.success ||
        confirmation.status !== "awaiting_confirmation"
      ) {
        process.exitCode = 1;
        return;
      }

      if (
        confirmation.amount !== amount ||
        confirmation.fee !== 0 ||
        confirmation.total !== amount ||
        confirmation.subscriberId !== subscriber.subscriberId
      ) {
        throw new Error("Confirmation details mismatch");
      }

      // STEP 8: Manual approval
      const rl = createInterface({
        input: stdin,
        output: stdout,
      });

      let approval;

      try {
        approval = await rl.question(
          "\nReal financial payment. Type YES to confirm: "
        );
      } finally {
        rl.close();
      }

      if (approval !== "YES") {
        return;
      }

      // STEP 9: Protected final confirmation
      const result = await confirmHttpPayment({
        session,
        store,
        orderId,
        subscriber,
        confirmation,
      });

      if (result.status !== "completed") {
        process.exitCode = 1;
      }

    });

  } catch (error) {
    // Do not print full HTTP errors containing cookies
    console.error(
      "Live payment test stopped:",
      error?.name || "Unknown error"
    );

    process.exitCode = 1;

  } finally {
    try {
      if (session) {
        await removeHttpSession(providerId);
      }
    } finally {
      store?.close();
    }
  }
}

test();