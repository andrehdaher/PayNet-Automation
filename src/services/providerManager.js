
import { providers } from "../config/providers.js";

import { viewProvider } from "../providers/view/index.js";

import { sawaProvider } from "../providers/sawa/index.js";

import { ispcareProvider } from "../providers/ispcare/index.js";

// ==========================================
// Registered adapters
// ==========================================

const adapters = new Map([
  ["ispcare", ispcareProvider],
  ["view", viewProvider],
  ["sawa", sawaProvider],
]);

// ==========================================
// Get provider
// ==========================================

export function getProvider(id) {
  if (!Object.hasOwn(providers, id)) {
    throw new Error(`Provider not found: ${id}`);
  }

  const config = providers[id];

  if (!config.enabled) {
    throw new Error(`Provider is disabled: ${id}`);
  }

  if (!["http", "browser", "hybrid"].includes(config.mode)) {
    throw new Error(`Invalid provider mode: ${id}`);
  }

  const adapter = adapters.get(config.adapter);

  if (!adapter) {
    throw new Error(`Adapter not found: ${config.adapter}`);
  }

  if (!config.url || !config.username || !config.password) {
    throw new Error(`Incomplete provider configuration: ${id}`);
  }

  if (config.mode === "http") {
    const requiredMethods = [
      "login",
      "search",
      "prepare",
      "submit",
      "confirm",
    ];

    for (const method of requiredMethods) {
      if (typeof adapter.http?.[method] !== "function") {
        throw new Error(
          `Missing HTTP method: ${id}.${method}`
        );
      }
    }
  }

  return {
    config,
    adapter,
  };
}
