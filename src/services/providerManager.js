import { providers } from "../config/providers.js";
import { viewProvider } from "../providers/view/index.js";
import {
  ispcareProvider,
} from "../providers/ispcare/index.js";

// ==========================================
// Registered adapters
// ==========================================

const adapters = new Map([
  ["ispcare", ispcareProvider],
  ["view", viewProvider],
]);
// ==========================================
// Get provider
// ==========================================

export function getProvider(id) {

  // Check provider existence

  if (!Object.hasOwn(providers, id)) {
    throw new Error(`Provider not found: ${id}`);
  }

  const config = providers[id];

  // Check provider availability

  if (!config.enabled) {
    throw new Error(`Provider is disabled: ${id}`);
  }

  // Validate provider mode

  if (!["http", "browser", "hybrid"].includes(config.mode)) {
    throw new Error(`Invalid provider mode: ${id}`);
  }

  // Select shared adapter

  const adapter = adapters.get(config.adapter);

  if (!adapter) {
    throw new Error(
      `Adapter not found: ${config.adapter}`
    );
  }

  // Validate provider configuration

  if (
    !config.url ||
    !config.username ||
    !config.password
  ) {
    throw new Error(
      `Incomplete provider configuration: ${id}`
    );
  }

  return {
    config,
    adapter,
  };
}