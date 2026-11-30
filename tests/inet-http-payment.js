import "dotenv/config";

import {
  getProvider,
} from "../src/services/providerManager.js";

import {
  getHttpSession,
  removeHttpSession,
} from "../src/services/sessionManager.js";

import {
  prepareHttpPayment,
  submitHttpPayment,
} from "../src/providers/inet/httpPayment.js";
async function test() {
  const providerId = "inet";

  try {
    const phone = process.argv[2];
    const amount = process.argv[3];

if (!amount) {
  throw new Error("Payment amount is required");
}

    if (!phone) {
      throw new Error("Phone number is required");
    }

    const { config, adapter } =
      getProvider(providerId);

    const session = await getHttpSession(
      providerId,
      config.url
    );

    // S
    await adapter.http.login(session, config);

    const searchResult =
      await adapter.http.search(session, phone);

    if (
      !searchResult.success ||
      searchResult.status !== "ready_for_payment"
    ) {

      return;
    }

    const subscriber = searchResult.subscriber;

    // Step 3: Open payment form
// Step 3: Prepare payment
const paymentResult = await prepareHttpPayment(
  session,
  subscriber,
  amount
);

const submitPreparation =
  process.argv.includes("--submit-preparation");

if (!submitPreparation) {
  return;
}

const confirmationResult = await submitHttpPayment(
  session,
  paymentResult
);
if (!confirmationResult.success) {

  return;
}


  } catch (error) {
    console.error(
      "INET HTTP payment test failed:",
      error.message
    );

    process.exitCode = 1;

  } finally {
    await removeHttpSession(providerId);
  }
}

test();