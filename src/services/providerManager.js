import { providers } from "../config/providers.js";
import { inetProvider } from "../providers/inet/index.js";

const adapters = new Map([["inet", inetProvider]]);
export function getProvider(id) {
  if (!adapters.has(id) || !Object.hasOwn(providers, id)) throw new Error("Provider not found");
  const config = providers[id];
  if (!config.enabled) throw new Error("Provider is disabled");
  if (!["http", "browser", "hybrid"].includes(config.mode)) throw new Error("Invalid provider mode");
  return { config, adapter: adapters.get(id) };
}
