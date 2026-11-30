import "dotenv/config";
import mongoose from "mongoose";

import {
  connectDatabase,
} from "../src/config/database.js";

import AutomationPayment
  from "../src/models/AutomationPayment.js";

try {
  await connectDatabase();

  if (mongoose.connection.name !== "paynet_automation") {
    throw new Error("Unexpected database name");
  }

  console.log("[MongoDB] Creating indexes...");

  await AutomationPayment.createIndexes();

  console.log("[MongoDB] Indexes created successfully");

  const indexes =
    await AutomationPayment.collection.indexes();

  console.table(
    indexes.map((index) => ({
      name: index.name,
      unique: Boolean(index.unique),
    }))
  );

  const count =
    await AutomationPayment.countDocuments();

  console.log("Total payments:", count);

} catch (error) {
  console.error("Initialization failed:", error.message);

  process.exitCode = 1;

} finally {
  await mongoose.disconnect();
}