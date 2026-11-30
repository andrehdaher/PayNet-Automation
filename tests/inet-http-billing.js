import "dotenv/config";

import {
  getProvider,
} from "../src/services/providerManager.js";

import {
  getHttpSession,
  removeHttpSession,
} from "../src/services/sessionManager.js";

import {
  openHttpBillingPage,
} from "../src/providers/inet/httpSearch.js";

async function test() {
  const providerId = "inet";

  try {
    const { config, adapter } =
      getProvider(providerId);

    const session = await getHttpSession(
      providerId,
      config.url
    );


    await adapter.http.login(session, config);

    const result = await openHttpBillingPage(session);

    const secondResult =
      await openHttpBillingPage(session);

  } catch (error) {
    console.error("INET test failed:", error.message);

    process.exitCode = 1;

  } finally {
    await removeHttpSession(providerId);
  }
}

test();