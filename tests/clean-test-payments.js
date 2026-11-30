import "dotenv/config";
import mongoose from "mongoose";

import { connectDatabase } from "../src/config/database.js";
import AutomationPayment from "../src/models/AutomationPayment.js";

try {
  await connectDatabase();

  const result = await AutomationPayment.deleteMany({
    provider: "test-only",
    order_id: /^TEST-/,
  });

  console.log("Deleted test payments:", result.deletedCount);

  const remaining = await AutomationPayment.countDocuments();

  console.log("Remaining payments:", remaining);

} catch (error) {
  console.error(error.message);
  process.exitCode = 1;

} finally {
  await mongoose.disconnect();
}