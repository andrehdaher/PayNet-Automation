
import "dotenv/config";
import mongoose from "mongoose";
import assert from "node:assert/strict";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

import { connectDatabase } from "../src/config/database.js";
import AutomationPayment from "../src/models/AutomationPayment.js";
import { createPaymentEngine } from "../src/services/paymentEngine.js";
import { getProvider } from "../src/services/providerManager.js";
import { sawaProvider } from "../src/providers/sawa/index.js";
import { formatSawaPhone } from "../src/providers/sawa/httpSearch.js";

const rl = createInterface({
  input: stdin,
  output: stdout,
});

const ask = async (label) =>
  (await rl.question(label)).trim();

const normalizeName = (name) =>
  String(name ?? "")
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .trim();

// ==========================================
// 1. Canonical index comparison
// ==========================================

function canonical(value) {
  if (Array.isArray(value)) {
    return value
      .map(canonical)
      .sort((a, b) =>
        JSON.stringify(a).localeCompare(JSON.stringify(b))
      );
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])])
    );
  }

  return value;
}

// ==========================================
// 2. Verify MongoDB indexes
// ==========================================

async function verifyIndexes() {

  const actual =
    await AutomationPayment.collection.indexes();

  const expected = [
    {
      name: "unique_order_id",
      key: {
        order_id: 1,
      },
    },

    {
      name: "unique_provider_receipt",
      key: {
        provider: 1,
        receipt_number: 1,
      },
      partialFilterExpression: {
        receipt_number: {
          $type: "string",
        },
      },
    },

    {
      name: "unique_provider_transaction",
      key: {
        provider: 1,
        transaction_id: 1,
      },
      partialFilterExpression: {
        transaction_id: {
          $type: "string",
        },
      },
    },

    {
      name: "one_unresolved_per_subscriber_v2",
      key: {
        provider: 1,
        subscriber_id: 1,
      },
      partialFilterExpression: {
        subscriber_id: {
          $type: "string",
        },

        status: {
          $in: [
            "processing",
            "confirming",
            "verification_required",
          ],
        },
      },
    },
  ];

  for (const spec of expected) {

    const found = actual.find(
      (index) => index.name === spec.name
    );

    assert.ok(
      found?.unique === true,
      `Missing unique index: ${spec.name}`
    );

    assert.deepEqual(
      Object.entries(found.key),
      Object.entries(spec.key),
      `Wrong index key: ${spec.name}`
    );

    assert.deepEqual(
      canonical(found.partialFilterExpression ?? null),
      canonical(spec.partialFilterExpression ?? null),
      `Wrong index filter: ${spec.name}`
    );

    assert.ok(
      !found.sparse,
      `Unexpected sparse index: ${spec.name}`
    );
  }

  console.log(
    "[LIVE] Required MongoDB indexes verified"
  );
}

let orderId;
let engine;

try {

  // ==========================================
  // 3. Validate provider configuration
  // ==========================================

  if (!stdin.isTTY) {
    throw new Error(
      "An interactive terminal is required"
    );
  }

  console.log(
    "WARNING: REAL SAWA PAYMENT."
  );

  console.log(
    "HTTP is not encrypted. Use only an authorized account and an approved network; cancel if the risk is not acceptable."
  );

  const { config, adapter } = getProvider("sawa");

  assert.equal(config.adapter, "sawa");

  assert.equal(config.mode, "http");

  assert.equal(
    config.allowInsecureHttp,
    true,
    "SAWA HTTP is disabled; do not enable it without accepting the security risk"
  );

  assert.equal(
    new URL(config.url).origin,
    "http://sp.sawaisp.sy"
  );

  if (
    await ask("Type ACCEPT-HTTP-RISK to proceed: ") !==
    "ACCEPT-HTTP-RISK"
  ) {
    throw new Error("Cancelled");
  }

  // ==========================================
  // 4. Read payment details
  // ==========================================

  orderId = await ask(
    "Unique order ID (keep the SAME ID if checking later): "
  );

  assert.ok(
    orderId.length > 0 &&
    orderId.length <= 128 &&
    !/\s/.test(orderId),
    "Invalid order ID"
  );

  const rawPhone = await ask(
    "Subscriber phone: "
  );

  const providerPhone =
    formatSawaPhone(rawPhone);

  const phone =
    providerPhone.slice(2);

  const rawAmount = await ask(
    "Real amount (SAWA units): "
  );

  assert.match(
    rawAmount,
    /^\d+$/,
    "Invalid amount"
  );

  const amount = Number(rawAmount);

  assert.ok(
    Number.isSafeInteger(amount) &&
    amount > 0,
    "Invalid amount"
  );

  const expectedName = normalizeName(
    await ask(
      "Expected subscriber full name from an independent trusted record: "
    )
  );

  assert.ok(
    expectedName.length > 0,
    "Expected subscriber name is required"
  );

  // ==========================================
  // 5. Connect MongoDB
  // ==========================================

  await connectDatabase();

  await verifyIndexes();

  const existing =
    await AutomationPayment.findOne({
      order_id: orderId,
    }).lean();

  if (existing) {

    console.log(
      "[LIVE] Existing order, NO payment sent:",
      {
        orderId,
        status: existing.status,
        stage: existing.stage,
        reason: existing.reason,
      }
    );

    throw new Error(
      "Order already exists; reconcile it instead of sending again"
    );
  }

  // ==========================================
  // 6. Create live SAWA adapter
  // ==========================================

  let approved = false;

  const liveAdapter = {

    ...adapter,

    http: {

      ...adapter.http,

      async search(
        session,
        requestedPhone,
        providerConfig
      ) {

        const result = await sawaProvider.search(
          session,
          requestedPhone,
          providerConfig
        );

        if (
          result?.success !== true ||
          result.status !== "subscriber_found"
        ) {
          return result;
        }

        const subscriber = result.subscriber;

        // Verify subscriber details against
        // an independent trusted customer record

        if (
          subscriber.requestedPhone !== providerPhone ||
          subscriber.subscriberId !== providerPhone ||
          subscriber.phone !== phone ||
          normalizeName(subscriber.name) !== expectedName
        ) {

          return {
            success: false,
            provider: "sawa",
            status: "manual_required",
            reason: "OPERATOR_IDENTITY_MISMATCH",
          };
        }

        // ==================================
        // 7. Display subscriber information
        // ==================================

        console.log(
          "[LIVE] Review before REAL payment:",
          {
            orderId,
            phone: providerPhone,
            name: subscriber.name,
            amount,
            balance: subscriber.balance,
            monthlyCost: subscriber.monthlyCost,
          }
        );

        console.log(
          "Confirm the phone and name against an independent authorized customer record. The lookup alone is NOT independent proof of identity."
        );

        // ==================================
        // 8. Manual payment confirmation
        // ==================================

        const confirmation =
          `PAY ${orderId} ${providerPhone} ${amount}`;

        if (
          approved ||
          await ask(
            `Type ${confirmation} to send ONE real payment (anything else cancels): `
          ) !== confirmation
        ) {

          return {
            success: false,
            provider: "sawa",
            status: "manual_required",
            reason: "OPERATOR_CANCELLED",
          };
        }

        approved = true;

        return {

          ...result,

          status: "ready_for_payment",

          identityVerified: true,

          identityVerificationMethod:
            "operator_confirmed",

          subscriber: {

            ...subscriber,

            identityVerified: true,

            identityVerificationMethod:
              "operator_confirmed",
          },
        };
      },
    },
  };

  // ==========================================
  // 9. Initialize Payment Engine
  // ==========================================

  engine = createPaymentEngine({

    getProvider(id) {

      assert.equal(id, "sawa");

      return {
        config,
        adapter: liveAdapter,
      };
    },
  });

  // ==========================================
  // 10. Execute real payment
  // ==========================================

  const result = await engine.executePayment({

    orderId,

    provider: "sawa",

    phone,

    amount,
  });

  console.log(
    "[LIVE] Engine result:",
    result
  );

  // ==========================================
  // 11. Read saved payment status
  // ==========================================

  console.log(
    "[LIVE] Stored status:",
    await engine.getPaymentStatus(orderId)
  );

  if (result.status !== "completed") {

    console.log(
      "[LIVE] NOT confirmed complete. Do not retry with a new order ID; check the provider's records first."
    );
  }

} catch (error) {

  console.error(
    "[LIVE] Stopped:",
    error.message
  );

  if (engine && orderId) {

    try {

      console.log(
        "[LIVE] Stored status:",
        await engine.getPaymentStatus(orderId)
      );

    } catch {

      console.error(
        "[LIVE] Cannot read stored status; reconcile before retrying"
      );
    }
  }

  process.exitCode = 1;

} finally {

  rl.close();

  await mongoose.disconnect();
}
