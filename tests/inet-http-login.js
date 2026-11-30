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
    // Get provider configuration
    const { config, adapter } =
      getProvider(providerId);

    // Create HTTP session
    const session = await getHttpSession(
      providerId,
      config.url
    );


    // Login without browser
    const result = await adapter.http.login(
      session,
      config
    );

  } catch (error) {
    console.error("HTTP login failed:", error.message);

    process.exitCode = 1;

  } finally {
    await removeHttpSession(providerId);
  }
}

test();