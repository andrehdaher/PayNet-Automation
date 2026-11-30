import "dotenv/config";

import {
  getProvider,
} from "../src/services/providerManager.js";

import {
  getHttpSession,
  removeHttpSession,
} from "../src/services/sessionManager.js";

async function test() {
  const providerId = "inet";

  try {
    const phone = process.argv[2];

    if (!phone) {
      throw new Error("Phone number is required");
    }

    const { config, adapter } =
      getProvider(providerId);

    const session = await getHttpSession(
      providerId,
      config.url
    );

    await adapter.http.login(session, config);

    const result = await adapter.http.search(
      session,
      phone
    );

    if (result.status === "manual_required") {

      return;
    }

  } catch (error) {
    console.error("HTTP search failed:", error.message);

    process.exitCode = 1;

  } finally {
    await removeHttpSession(providerId);
  }
}

test();