import "dotenv/config";
import mongoose from "mongoose";

import app from "./src/app.js";
import { env } from "./src/config/env.js";
import { connectDatabase } from "./src/config/database.js";

import { closeBrowser } from "./src/services/browserManager.js";
import { closeAllHttpSessions } from "./src/services/sessionManager.js";

import AutomationPayment from "./src/models/AutomationPayment.js";

// =====================================
// 1. Connect to MongoDB
// =====================================

try {
  await connectDatabase();

  if (mongoose.connection.name !== "paynet_automation") {
    throw new Error("Unexpected database name");
  }

  // =====================================
  // 2. Ensure payment protection indexes
  // =====================================

  await AutomationPayment.createIndexes();

  console.log("[MongoDB] Payment indexes ready");

} catch (error) {
  console.error("[Server] Startup failed:", error.name);

  process.exit(1);
}

// =====================================
// 3. Start server
// =====================================

const server = app.listen(env.port, env.host, () => {
  console.log(
    `PayNet Automation: http://${env.host}:${env.port}/api/health`
  );
});

// =====================================
// 4. Graceful shutdown
// =====================================

let stopping = false;

const shutdown = () => {
  if (stopping) return;

  stopping = true;

  console.log("[Server] Shutting down...");

  server.close(async () => {
    const results = await Promise.allSettled([
      closeAllHttpSessions(),
      closeBrowser(),
      mongoose.disconnect(),
    ]);

    if (
      results.some(
        (result) => result.status === "rejected"
      )
    ) {
      process.exitCode = 1;
    }

    console.log("[Server] Shutdown finished");
  });
};

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);