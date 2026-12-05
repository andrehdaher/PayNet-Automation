import "dotenv/config";
import mongoose from "mongoose";

import { connectDatabase } from "../src/config/database.js";

import AutomationPayment from "../src/models/AutomationPayment.js";

const applyChanges = process.argv.includes("--apply");

const unresolvedStatuses = [
  "processing",
  "confirming",
  "verification_required",
];

try {

  // 1. Connect to MongoDB

  await connectDatabase();

  if (mongoose.connection.name !== "paynet_automation") {
    throw new Error("Unexpected database name");
  }

  // 2. Read existing indexes

  const existingIndexes =
    await AutomationPayment.collection.indexes();

  console.log("\n========== CURRENT INDEXES ==========");

  console.table(
    existingIndexes.map((index) => ({
      name: index.name,
      unique: index.unique === true,
      fields: JSON.stringify(index.key),
    }))
  );

  // 3. Check existing payments

  const totalPayments =
    await AutomationPayment.countDocuments();

  const unresolvedPayments =
    await AutomationPayment.countDocuments({
      status: {
        $in: unresolvedStatuses,
      },
    });

  console.log("Total payments:", totalPayments);
  console.log("Unresolved payments:", unresolvedPayments);

  // 4. Check duplicate unresolved subscribers

  const conflicts = await AutomationPayment.aggregate([
    {
      $match: {
        subscriber_id: {
          $type: "string",
        },

        status: {
          $in: unresolvedStatuses,
        },
      },
    },
    {
      $group: {
        _id: {
          provider: "$provider",
          subscriberId: "$subscriber_id",
        },

        count: {
          $sum: 1,
        },
      },
    },
    {
      $match: {
        count: {
          $gt: 1,
        },
      },
    },
    {
      $count: "total",
    },
  ]);

  const conflictCount = conflicts[0]?.total ?? 0;

  console.log("Subscriber conflicts:", conflictCount);

  if (conflictCount > 0) {
    throw new Error(
      "Unresolved subscriber conflicts found"
    );
  }

  // 5. Apply indexes only when requested

  if (!applyChanges) {

    console.log("\n[CHECK] Database inspection passed");

    console.log("[CHECK] No changes were made");

  } else {

    console.log("\n[Migration] Creating indexes...");

    await AutomationPayment.createIndexes();

    // 6. Verify new protection index

    const indexes =
      await AutomationPayment.collection.indexes();

    const protectionIndex = indexes.find(
      (index) =>
        index.name === "one_unresolved_per_subscriber_v2"
    );

    const indexedStatuses =
      protectionIndex?.partialFilterExpression?.status?.$in;

    if (
      !protectionIndex ||
      protectionIndex.unique !== true ||
      protectionIndex.key.provider !== 1 ||
      protectionIndex.key.subscriber_id !== 1 ||
      !Array.isArray(indexedStatuses) ||
      indexedStatuses.length !== unresolvedStatuses.length ||
      !unresolvedStatuses.every(
        (status) => indexedStatuses.includes(status)
      )
    ) {
      throw new Error(
        "Payment protection index verification failed"
      );
    }

    console.log("\n========== UPDATED INDEXES ==========");

    console.table(
      indexes.map((index) => ({
        name: index.name,
        unique: index.unique === true,
        fields: JSON.stringify(index.key),
      }))
    );

    console.log("\nProtection index:");

    console.dir(protectionIndex, {
      depth: null,
    });

    console.log("[Migration] New protection index verified");

    console.log("[Migration] Existing indexes preserved");

    console.log("[Migration] Completed successfully");
  }

} catch (error) {

  console.error("[Migration] Failed:", {
    name: error.name,
    code: error.code,
    message: error.message,
  });

  process.exitCode = 1;

} finally {

  await mongoose.disconnect();

  console.log("[MongoDB] Disconnected");
}